import {useEffect,useRef,useState} from 'react';
import {api,getToken} from '../api.ts';
import {type ConnectivityNote,validScope,scopeKey,parseNote} from '../roadConnectivityNote.ts';
import {type RoadCapability,type RoadSendMode,decodeRoadCapability,resolveRoadReceipt} from '../roadConnectivitySync.ts';
import {deriveRoadNoteKey} from '../roadConnectivityCipher.ts';
import {deriveRoadLocalSession,type RoadLocalSession} from '../roadConnectivitySession.ts';
import {inspectRoadDiscard} from '../roadConnectivityDiscard.ts';
import {withRoadNetworkBudget} from '../roadConnectivityNetworkBudget.ts';
import {RoadConnectivityNote} from './RoadConnectivityNote.tsx';
import {RoadConnectivitySharing} from './RoadConnectivitySharing.tsx';

export function RoadConnectivityEntry({accountId,orderId}:{accountId:string;orderId:string}){
  const scope={accountId,orderId};
  if(!validScope(scope))return null;
  return <Bound key={scopeKey(scope)} accountId={accountId} orderId={orderId}/>;
}
function Bound({accountId,orderId}:{accountId:string;orderId:string}){
  const token=useRef(getToken());
  const live=useRef(false);
  const revoked=useRef(false);
  const [bound,setBound]=useState<{cap:RoadCapability;storageKey:CryptoKey;session:RoadLocalSession}|null>(null);
  const path='/api/orders/'+orderId+'/road-connectivity';
  const current=()=>live.current&&!revoked.current&&!!token.current&&getToken()===token.current;
  useEffect(()=>{
    live.current=true;
    const controller=new AbortController();
    const invalidate=()=>{revoked.current=true;controller.abort();setBound(null);};
    window.addEventListener('traksos-auth-session-change',invalidate);
    if(current()&&token.current)void Promise.all([
      api('GET',path+'/capability',undefined,{signal:controller.signal}),
      deriveRoadNoteKey(token.current,{accountId,orderId}),
      deriveRoadLocalSession(token.current,accountId)
    ]).then(([raw,storageKey,session])=>{
      if(!current()||controller.signal.aborted)return;
      const cap=decodeRoadCapability(raw);
      setBound(cap?{cap,storageKey,session}:null);
    })
      .catch(()=>{if(current())setBound(null);});
    return ()=>{live.current=false;controller.abort();
      window.removeEventListener('traksos-auth-session-change',invalidate);};
  },[path]);
  if(!bound||!current())return null;
  const {cap,storageKey,session}=bound;
  async function send(note:ConnectivityNote,signal:AbortSignal,mode:RoadSendMode){
    if(!parseNote(note,{accountId,orderId}))throw new Error('Wrong note scope');
    const active=()=>current()&&!signal.aborted&&!document.hidden;
    return withRoadNetworkBudget(signal,active,guard=>resolveRoadReceipt(note,mode,
      ()=>guard.read(child=>api('GET',path+'/receipt/'+note.id,undefined,{signal:child})),
      ()=>guard.read(child=>api('GET',path+'/capability',undefined,{signal:child})),
      ()=>guard.write(child=>api('POST',path,note,{signal:child})),guard.active));
  }
  async function inspectDiscard(note:ConnectivityNote,signal:AbortSignal){
    if(!parseNote(note,{accountId,orderId}))throw Error('Wrong note scope');
    const active=()=>current()&&!signal.aborted&&!document.hidden;
    return withRoadNetworkBudget(signal,active,guard=>inspectRoadDiscard(note,
      ()=>guard.read(child=>api('GET',path+'/receipt/'+note.id,undefined,{signal:child})),
      ()=>guard.read(child=>api('GET',path+'/capability',undefined,{signal:child})),guard.active));
  }
  return <>
    <RoadConnectivityNote enabled={true} allowNew={cap.enabled} maxAgeMs={cap.maxAgeMs}
      scope={{accountId,orderId}} sessionGeneration="bound" storageKey={storageKey} session={session} isCurrent={current} send={send} inspectDiscard={inspectDiscard}/>
    <RoadConnectivitySharing accountId={accountId} orderId={orderId} recipient={false}/>
  </>;
}
