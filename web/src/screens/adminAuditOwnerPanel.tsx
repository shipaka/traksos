import {useLayoutEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {createAdminAuditSignalEventBridge,bindAdminAuditBrowserEvents} from './adminAuditSignalEventBridge.ts';
import {createAdminAuditGrantBrowserTransport} from './adminAuditGrantBrowserTransport.ts';
import {AdminAuditSignalCard} from './adminAuditSignalCard.tsx';
import {captureOwnerPanelSession,liveOwnerPanelSession,ownerPanelCanDisplay} from './adminAuditOwnerPanelSession.ts';
import type {AuditLifecycleSnapshot} from './adminAuditSignalLifecycle.ts';

type Props={
  enabled:boolean;
  // Canonical parent-owned, opaque, never reused generation; null when uncertain.
  generation:string|null;
  getLiveGeneration:()=>string|null;
};
type Published={snapshot:AuditLifecycleSnapshot;now:number;foreground:boolean;connected:boolean};
type Handle={refresh:()=>Promise<boolean>;generation:string;running:boolean};
const clock=()=>Math.floor(performance.now());
/** Candidate slot, not mounted in the approved admin workspace yet. */
export function AdminAuditOwnerPanel({enabled,generation,getLiveGeneration}:Props){
  const [published,setPublished]=useState<Published|null>(null);
  const [busy,setBusy]=useState(false);
  const [attempted,setAttempted]=useState(false);
  const data=useRef<HTMLDivElement|null>(null);
  const handle=useRef<Handle|null>(null);
  const capturedSession=useRef<ReturnType<typeof captureOwnerPanelSession>>(null);
  const parent=useRef({enabled,generation,getLiveGeneration});
  // Refresh committed parent props before the next browser paint.
  useLayoutEffect(()=>{parent.current={enabled,generation,getLiveGeneration};});
  const current=()=>liveOwnerPanelSession(
    capturedSession.current,enabled&&generation===capturedSession.current?.generation,getLiveGeneration(),getToken());
  useLayoutEffect(()=>{
    let closed=false;
    const captured=captureOwnerPanelSession(enabled,generation,getToken());
    capturedSession.current=captured;
    const live=()=>{
      const p=parent.current;
      return liveOwnerPanelSession(captured,p.enabled,p.getLiveGeneration(),getToken());
    };
    setPublished(null);setBusy(false);setAttempted(false);
    if(data.current)data.current.style.visibility='hidden';
    if(!captured||live()===null)return;
    const transport=createAdminAuditGrantBrowserTransport(live);
    const bridge=createAdminAuditSignalEventBridge({
      now:clock,sessionGeneration:live,
      environment:()=>({foreground:document.visibilityState==='visible',connected:navigator.onLine===true}),
      acquire:transport.acquire,read:transport.read,
      schedule:(fn,delay)=>{const t=window.setTimeout(fn,delay);return ()=>window.clearTimeout(t);},
      publish:(snapshot,now,env)=>{
        if(closed)return;
        // Hide old rendered content immediately, independently of React scheduling.
        if(data.current)data.current.style.visibility='hidden';
        setPublished({snapshot,now,...env});
      }
    });
    const unbind=bindAdminAuditBrowserEvents(bridge,window,document);
    const h:Handle={refresh:bridge.refresh,generation:captured.generation,running:false};handle.current=h;
    return ()=>{
      closed=true;handle.current=null;capturedSession.current=null;
      if(data.current)data.current.style.visibility='hidden';
      unbind();transport.clear();
    };
  },[enabled,generation,getLiveGeneration]);
  const now=clock(),live=current();
  const canDisplay=!!published&&ownerPanelCanDisplay(published.snapshot,live,now,
    published.foreground&&document.visibilityState==='visible',published.connected&&navigator.onLine===true);
  useLayoutEffect(()=>{
    // Re-check the parent/session and deadline at actual commit, not only render.
    const s=published?.snapshot;
    const safe=!!s&&!!published&&canDisplay&&ownerPanelCanDisplay(s,current(),clock(),
      published.foreground&&document.visibilityState==='visible',published.connected&&navigator.onLine===true);
    if(data.current)data.current.style.visibility=safe?'visible':'hidden';
  });
  async function refresh(){
    const h=handle.current;
    if(!h||h.running||h.generation!==current())return;
    h.running=true;
    if(data.current)data.current.style.visibility='hidden';
    setBusy(true);setAttempted(true);
    try{await h.refresh();}
    finally{h.running=false;if(handle.current===h)setBusy(false);}
  }
  if(!enabled||!generation||!live)return null;
  return <section className="stack" aria-label="Контроль административных действий">
    <button type="button" className="btn" disabled={busy} onClick={()=>void refresh()}>
      {busy?'Получаем данные…':'Обновить сигналы аудита'}
    </button>
    {attempted&&!busy&&!canDisplay&&<p role="status" className="note">Сигналы недоступны. Отсутствие данных не означает отсутствие отклонений.</p>}
    {canDisplay&&published&&<div ref={data} style={{visibility:'hidden'}}>
      <AdminAuditSignalCard current={published.snapshot.current} envelope={published.snapshot.envelope}
        nowMs={now} foreground={published.foreground} connected={published.connected}/>
    </div>}
  </section>;
}
