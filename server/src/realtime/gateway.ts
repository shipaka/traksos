import type http from 'node:http';
import { WebSocketServer } from 'ws';
import type { Db } from '../db/index.ts';
import type { AuthService } from '../services/auth.ts';
import type { Hub } from './hub.ts';
import type { AuthUser } from '../http/router.ts';
import { bearer } from '../app.ts';
import { createAuthAdmission } from './authAdmission.ts';
import { chatHintMode } from './chatHint.ts';
import { earlySpread, nextAuthDue, retryDelay } from './authSchedule.ts';

type RealtimeAuth = Pick<AuthService,'authenticate'|'consumeRealtimeTicket'|'authenticateRealtimeSession'>;
export type RealtimeGatewayDependencies = { auth:RealtimeAuth; hub:Hub };
export type RealtimeGatewayOptions = {
  reauthEveryMs?:number; pingEveryMs?:number;
  handshakeDeadlineMs?:number; reauthDeadlineMs?:number;
  handshakeCapacity?:number; reauthCapacity?:number;
  reauthSpreadMs?:number; reauthBusyWaitMs?:number;
};

function deadlineMs(value: number | undefined, fallback: number) {
  const ms = value ?? fallback;
  if (!Number.isSafeInteger(ms) || ms < 1 || ms > 2_147_483_647)
    throw new RangeError('Invalid realtime authorization deadline');
  return ms;
}

// Snapshot the authority fields actually returned by AuthService. This is not
// an organization-membership epoch; other permission sources remain HTTP-only.
function accessFingerprint(user: AuthUser) {
  return JSON.stringify([user.id, user.status, user.owner_id, [...user.roles].sort()]);
}

/**
 * Real /ws gateway, shared by production and isolated load tests. A connection
 * is not proof of permanent authorization: periodically recheck the session
 * and roles, and close the socket when the account or role is revoked.
 *
 * This is deliberately a metadata-only hint channel. Chat and order content stays
 * in permission-checked HTTP endpoints. Do not send credentials in messages.
 */
export function attachRealtimeGateway(server:http.Server,app:RealtimeGatewayDependencies,
  db:Db,options:RealtimeGatewayOptions={}){
  const pingEveryMs=deadlineMs(options.pingEveryMs,25_000);
  const reauthEveryMs=deadlineMs(options.reauthEveryMs,30_000);
  const handshakeDeadlineMs=deadlineMs(options.handshakeDeadlineMs,10_000);
  const reauthDeadlineMs=deadlineMs(options.reauthDeadlineMs,5_000);
  const reauthSpreadMs=options.reauthSpreadMs??Math.min(6000,Math.floor(reauthEveryMs/5));
  // Validate configuration before installing listeners, including zero jitter.
  earlySpread(reauthEveryMs,reauthSpreadMs,0);
  const reauthBusyWaitMs=options.reauthBusyWaitMs??250;
  if(!Number.isSafeInteger(reauthBusyWaitMs)||reauthBusyWaitMs<0||reauthBusyWaitMs>250)
    throw new RangeError('Invalid realtime busy wait');
  const nextDelay=()=>earlySpread(reauthEveryMs,reauthSpreadMs,Math.random());
  // Independent lanes reserve capacity for established sessions during a
  // reconnect wave. Each lease covers actual unsettled async work.
  const handshakeAdmission=createAuthAdmission(options.handshakeCapacity??4);
  const reauthAdmission=createAuthAdmission(options.reauthCapacity??4);
  const wss=new WebSocketServer({noServer:true});
  server.on('upgrade',(req,socket,head)=>{
    // A stalled database must not retain an open unauthenticated transport.
    // Destroying the socket does not cancel an already-started database query.
    let releaseHandshake:(()=>void)|null=null;
    const handshakeDeadline=performance.now()+handshakeDeadlineMs;
    const handshakeTimer=setTimeout(()=>socket.destroy(),handshakeDeadlineMs);
    const onPendingError=()=>socket.destroy();
    socket.on('error',onPendingError);
    const abandoned=()=>socket.destroyed||performance.now()>=handshakeDeadline;
    const clearHandshake=()=>{
      clearTimeout(handshakeTimer);
      socket.removeListener('error',onPendingError);
    };
    void (async()=>{
      const url=new URL(req.url??'/', 'http://x');
      if(url.pathname!=='/ws')return socket.destroy();
      const chatHints=chatHintMode(url.searchParams);
      if(chatHints===null)return socket.destroy();
      releaseHandshake=handshakeAdmission.tryAcquire();
      // Reject before consuming a ticket or querying the database. Do not
      // retain sockets in an unbounded waiting queue.
      if(!releaseHandshake)return socket.destroy();
      // New clients exchange their bearer for a single-use 30-second ticket.
      // Legacy raw-token clients remain temporarily supported during rollout.
      let access;
      if(url.searchParams.has('ticket')){
        // A ticket attempt has exactly one credential. Never fall back to a
        // legacy bearer after an invalid, ambiguous or consumed ticket.
        if(url.searchParams.getAll('ticket').length!==1 ||
            url.searchParams.has('token') || req.headers.authorization!==undefined)
          return socket.destroy();
        const ticket=url.searchParams.get('ticket')??'';
        const session=await app.auth.consumeRealtimeTicket(ticket);
        if(abandoned()||!session)return socket.destroy();
        access={user:session.user,
          validate:()=>app.auth.authenticateRealtimeSession(session.sessionHash)};
      }else{
        const token=bearer(req);
        if(!token)return socket.destroy();
        const user=await app.auth.authenticate(token);
        if(abandoned()||!user)return socket.destroy();
        access={user,validate:()=>app.auth.authenticate(token)};
      }
      const user=access.user;
      const fingerprint=accessFingerprint(user);
      const previewUntil=user.roles.includes('admin')
        ? (await db.one<{admin_preview_until:Date|null}>(
            'select admin_preview_until from users where id=$1',[user.id]))?.admin_preview_until??null
        : null;
      // Ticket consumption / initial bearer auth and the preview lookup are
      // asynchronous. Do not register a socket using only that old snapshot.
      if(abandoned())return socket.destroy();
      const current=await access.validate();
      if(abandoned() || !current || accessFingerprint(current)!==fingerprint)
        return socket.destroy();
      const previewExpiry=previewUntil===null?null:new Date(previewUntil).getTime();
      if(previewExpiry!==null && (!Number.isFinite(previewExpiry)||previewExpiry<=Date.now()))
        return socket.destroy();
      clearHandshake();
      wss.handleUpgrade(req,socket,head,ws=>{
        let ended=false,validating=false,waitingForCapacity=false;
        let authTimer:ReturnType<typeof setTimeout>|null=null;
        let recheckTimer:ReturnType<typeof setTimeout>|null=null;
        let due=performance.now()+nextDelay();
        let previewTimer:ReturnType<typeof setTimeout>|null=null;
        const stop=()=>{
          if(ended)return;
          ended=true;
          clearInterval(ping);
          if(recheckTimer!==null)clearTimeout(recheckTimer);
          if(authTimer!==null)clearTimeout(authTimer);
          if(previewTimer!==null)clearTimeout(previewTimer);
          // Stop routing immediately, independent of the close handshake.
          app.hub.remove(user.id,ws);
        };
        const deny=(reason:string,code=1008)=>{
          stop();
          if(ws.readyState===1)ws.close(code,reason);
        };
        const ping=setInterval(()=>{if(!ended&&ws.readyState===1)ws.ping()},pingEveryMs);
        const scheduleRecheck=(delay:number)=>{
          if(ended||ws.readyState!==1)return;
          if(recheckTimer!==null)clearTimeout(recheckTimer);
          recheckTimer=setTimeout(recheck,Math.max(1,Math.ceil(delay)));
        };
        function recheck(){
          recheckTimer=null;
          if(ended||ws.readyState!==1||validating)return;
          const now=performance.now();
          if(now<due){scheduleRecheck(due-now);return;}
          const deadline=due+reauthDeadlineMs;
          if(now>=deadline){deny('Authentication unavailable');return;}
          // A delayed retry callback must not silently reopen an expired
          // busy window even if capacity happens to be free by then.
          if(waitingForCapacity&&now>=due+reauthBusyWaitMs){deny('Authentication busy',1013);return;}
          const releaseReauth=reauthAdmission.tryAcquire();
          if(!releaseReauth){
            waitingForCapacity=true;
            const delay=retryDelay(now,deadline,due+reauthBusyWaitMs,Math.random());
            if(delay===null){deny('Authentication busy',1013);return;}
            scheduleRecheck(delay);return;
          }
          waitingForCapacity=false;
          validating=true;
          authTimer=setTimeout(()=>deny('Authentication unavailable'),Math.ceil(deadline-now));
          // At most one outstanding check per connection. A timeout ends
          // this connection, not the underlying database query.
          void Promise.resolve().then(()=>access.validate()).then(current=>{
            if(ended||ws.readyState!==1)return;
            if(performance.now()>=deadline){
              deny('Authentication unavailable');
              return;
            }
            if(!current||accessFingerprint(current)!==fingerprint){
              deny('Access changed');return;
            }
            due=nextAuthDue(due,performance.now(),nextDelay());
          }).catch(()=>{
            if(!ended)deny('Authentication unavailable');
          }).finally(()=>{
            // Even when stop() already closed the transport, this lease is
            // released only after the actual auth promise settles.
            releaseReauth();
            if(authTimer!==null)clearTimeout(authTimer);
            authTimer=null;
            validating=false;
            if(!ended)scheduleRecheck(due-performance.now());
          });
        }
        // Keep long preview dates safe from Node's 32-bit timer overflow.
        // Re-evaluate the wall clock on wake, not only the original delay.
        const armPreview=()=>{
          if(ended||previewExpiry===null)return;
          const remaining=previewExpiry-Date.now();
          if(remaining<=0){deny('Preview expired');return;}
          previewTimer=setTimeout(armPreview,Math.min(remaining,2_147_483_647));
        };
        ws.on('close',stop);
        ws.on('error',()=>{stop();ws.terminate()});
        app.hub.add(user.id,ws,chatHints);
        armPreview();
        if(!ended){
          scheduleRecheck(due-performance.now());
          ws.send(JSON.stringify({type:'hello',userId:user.id}));
        }
      });
    })().catch(()=>socket.destroy()).finally(()=>{
      clearHandshake();
      releaseHandshake?.();
    });
  });
  return wss;
}
