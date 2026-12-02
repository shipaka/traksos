import type { Db, Queryable } from '../db/index.ts';
import { assertChatLiveSession, requireChatSessionHash } from './chatLiveSession.ts';
import { readChatScopedInbox, markChatScopedNotificationRead, markChatScopedInboxRead } from './chatInbox.ts';

// The route supplies the digest of its authenticated bearer, never a body
// or query parameter. A shared session-row lock fences concurrent logout
// until transaction completion. The second wall-clock check also rejects
// expiry during the operation and rolls back an attempted read marker.
// Order/vehicle audience checks remain in the canonical S18 SQL. This
// is not a lock on all audience rows nor an atomic network-send guarantee.
async function withInboxSession<T>(
  db:Db, actorId:string, hash:string, operation:(q:Queryable)=>Promise<T>,
):Promise<T>{
  requireChatSessionHash(hash);
  return db.tx(async q=>{
    await assertChatLiveSession(q,actorId,hash);
    const result=await operation(q);
    await assertChatLiveSession(q,actorId,hash);
    return result;
  });
}

export function readLiveChatInbox(db:Db,actorId:string,hash:string){
  return withInboxSession(db,actorId,hash,q=>readChatScopedInbox(q,actorId));
}

export function markLiveChatNotificationRead(db:Db,actorId:string,hash:string,id:number){
  return withInboxSession(db,actorId,hash,q=>markChatScopedNotificationRead(q,actorId,id));
}

export function markLiveChatInboxRead(db:Db,actorId:string,hash:string){
  return withInboxSession(db,actorId,hash,q=>markChatScopedInboxRead(q,actorId));
}
