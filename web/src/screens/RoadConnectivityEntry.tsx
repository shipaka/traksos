import {useEffect,useRef,useState} from 'react';
import {ApiError,api,getToken} from '../api.ts';
import {type ConnectivityNote,validScope,scopeKey,parseNote} from '../roadConnectivityNote.ts';
import {type RoadCapability,type RoadSendMode,decodeRoadCapability,resolveRoadReceipt} from '../roadConnectivitySync.ts';
import {deriveRoadNoteKey} from '../roadConnectivityCipher.ts';
import {deriveRoadLocalSession,type RoadLocalSession} from '../roadConnectivitySession.ts';
import {inspectRoadDiscard} from '../roadConnectivityDiscard.ts';
import {RoadConnectivityNote} from './RoadConnectivityNote.tsx';
import {RoadConnectivitySharing} from './RoadConnectivitySharing.tsx';

export function RoadConnectivityEntry({accountId,orderId,sharingAvailable=false}:{accountId:string;orderId:string;sharingAvailable?:boolean}){
  const scope={accountId,orderId};
  if(!validScope(scope))return null;
  return <Bound key={scopeKey(scope)} accountId={accountId} orderId={orderId} sharingAvailable={sharingAvailable}/>;
}
function Bound({accountId,orderId,sharingAvailable}:{accountId:string;orderId:string;sharingAvailable:boolean}){
  const token=useRef(getToken());
  const live=useRef(false);
  const revoked=useRef(false);
  const [status,setStatus]=useState<'checking'|'unavailable'|'error'|'ready'>('checking');
  const [generation,setGeneration]=useState(0);
  const statusRef=useRef(status);statusRef.current=status;
  const [bound,setBound]=useState<{cap:RoadCapability;storageKey:CryptoKey;session:RoadLocalSession}|null>(null);
  const path='/api/orders/'+orderId+'/road-connectivity';
  const current=()=>live.current&&!revoked.current&&!!token.current&&getToken()===token.current;
  useEffect(()=>{
    live.current=true;
    const controller=new AbortController();
    const invalidate=()=>{revoked.current=true;controller.abort();setBound(null);setStatus('unavailable');};
    // Keep an already authorized local editor mounted: its own online handler
    // is responsible for checking receipts and honoring opt-in automatic sending.
    const reconnect=()=>{if(current()&&statusRef.current!=='ready'&&statusRef.current!=='unavailable')setGeneration(n=>n+1);};
    window.addEventListener('online',reconnect);
    if(current())setStatus('checking');
    window.addEventListener('traksos-auth-session-change',invalidate);
    if(current()&&token.current)void Promise.all([
      api('GET',path+'/capability',undefined,{signal:controller.signal}),
      deriveRoadNoteKey(token.current,{accountId,orderId}),
      deriveRoadLocalSession(token.current,accountId)
    ]).then(([raw,storageKey,session])=>{
      if(!current()||controller.signal.aborted)return;
      const cap=decodeRoadCapability(raw);
      setBound(cap?{cap,storageKey,session}:null);setStatus(cap?'ready':'unavailable');
    })
      .catch(error=>{if(current()&&!controller.signal.aborted){setBound(null);setStatus(error instanceof ApiError&&[401,403,404].includes(error.status)?'unavailable':'error');}});
    return ()=>{live.current=false;controller.abort();
      window.removeEventListener('online',reconnect);window.removeEventListener('traksos-auth-session-change',invalidate);};
  },[path,generation]);
  if(revoked.current||!token.current||getToken()!==token.current||status==='unavailable')return null;
  if(!bound||status!=='ready')return <section className="card stack" aria-label="Связь в районе поломки"><b>Связь в районе поломки</b><span role="status">{status==='checking'?'Проверяем доступность отметок…':'Не удалось проверить доступность отметок.'}</span>{status==='error'&&<button type="button" className="btn ghost small" onClick={()=>setGeneration(n=>n+1)}>Повторить проверку</button>}</section>;
  const {cap,storageKey,session}=bound;
  async function send(note:ConnectivityNote,signal:AbortSignal,mode:RoadSendMode){
    if(!parseNote(note,{accountId,orderId}))throw new Error('Wrong note scope');
    const active=()=>current()&&!signal.aborted&&!document.hidden;
    return resolveRoadReceipt(note,mode,
      ()=>api('GET',path+'/receipt/'+note.id,undefined,{signal}),
      ()=>api('GET',path+'/capability',undefined,{signal}),
      ()=>api('POST',path,note,{signal}),active);
  }
  async function inspectDiscard(note:ConnectivityNote,signal:AbortSignal){
    if(!parseNote(note,{accountId,orderId}))throw Error('Wrong note scope');
    const active=()=>current()&&!signal.aborted&&!document.hidden;
    return inspectRoadDiscard(note,
      ()=>api('GET',path+'/receipt/'+note.id,undefined,{signal}),
      ()=>api('GET',path+'/capability',undefined,{signal}),active);
  }
  return <>
    <RoadConnectivityNote enabled={true} allowNew={cap.enabled} maxAgeMs={cap.maxAgeMs}
      scope={{accountId,orderId}} sessionGeneration="bound" storageKey={storageKey} session={session} isCurrent={current} send={send} inspectDiscard={inspectDiscard}/>
    {sharingAvailable===true&&<RoadConnectivitySharing accountId={accountId} orderId={orderId} recipient={false}/>}
  </>;
}
