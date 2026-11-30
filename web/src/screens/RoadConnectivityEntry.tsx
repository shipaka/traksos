import {useEffect,useRef,useState} from 'react';
import {api,getToken} from '../api.ts';
import {type ConnectivityNote,validScope,scopeKey,parseNote} from '../roadConnectivityNote.ts';
import {type RoadCapability,decodeRoadCapability,syncRoadNote} from '../roadConnectivitySync.ts';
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
  const [cap,setCap]=useState<RoadCapability|null>(null);
  const path='/api/orders/'+orderId+'/road-connectivity';
  const current=()=>live.current&&!revoked.current&&!!token.current&&getToken()===token.current;
  useEffect(()=>{
    live.current=true;
    const controller=new AbortController();
    const invalidate=()=>{revoked.current=true;controller.abort();setCap(null);};
    window.addEventListener('traksos-auth-session-change',invalidate);
    if(current())void api('GET',path+'/capability',undefined,{signal:controller.signal})
      .then(raw=>{if(current()&&!controller.signal.aborted)setCap(decodeRoadCapability(raw));})
      .catch(()=>{if(current())setCap(null);});
    return ()=>{live.current=false;controller.abort();
      window.removeEventListener('traksos-auth-session-change',invalidate);};
  },[path]);
  if(!cap||!current())return null;
  async function send(note:ConnectivityNote,signal:AbortSignal){
    if(!parseNote(note,{accountId,orderId}))throw new Error('Wrong note scope');
    const active=()=>current()&&!signal.aborted&&!document.hidden;
    return syncRoadNote(note,cap!,
      ()=>api('GET',path+'/receipt/'+note.id,undefined,{signal}),
      ()=>api('POST',path,note,{signal}),active);
  }
  return <>
    <RoadConnectivityNote enabled={true} allowNew={cap.enabled} maxAgeMs={cap.maxAgeMs}
      scope={{accountId,orderId}} sessionGeneration="bound" isCurrent={current} send={send}/>
    <RoadConnectivitySharing accountId={accountId} orderId={orderId} recipient={false}/>
  </>;
}
