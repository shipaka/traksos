import {OwnerStaffActivityCard} from './ownerStaffActivityCard.tsx';
import {OwnerUnifiedStaffOverview} from './ownerUnifiedStaffOverview.tsx';
import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeStaffCapability,decodeStaffQueue,type StaffQueue} from './ownerStaffQueueView.ts';
import {OwnerDisputeSlaPanel} from './ownerDisputeSlaPanel.tsx';
const path='/api/mod/owner-attention/disputes';
const date=(v:string)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
const labels:Record<number,string>={1:'Срочно',2:'Обычно',3:'Не горит'};
export function OwnerStaffQueue(){
  const {me,mode}=useMe(),token=getToken();
  if(!token||!me||(mode!=='admin'&&mode!=='moderator')||!me.roles.includes(mode))return null;
  return <><OwnerUnifiedStaffOverview key={'overview:'+me.id+':'+mode+':'+token} token={token} role={mode}/>{mode==='admin'&&<OwnerStaffActivityCard key={'activity:'+me.id+':'+token} token={token}/>}<StaffCard key={me.id+':'+mode+':'+token} token={token} adminMode={mode==='admin'}/></>;
}
function StaffCard({token,adminMode}:{token:string;adminMode:boolean}){
  const [cap,setCap]=useState<{admin:boolean;sla:boolean}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [mine,setMine]=useState<StaffQueue|null>(null),[fallback,setFallback]=useState<StaffQueue|null>(null);
  const epoch=useRef(0),mounted=useRef(false),flight=useRef(false);
  const current=(n:number)=>mounted.current&&epoch.current===n&&getToken()===token&&document.visibilityState==='visible';
  useLayoutEffect(()=>{
    mounted.current=true;
    function invalidate(){
      ++epoch.current;flight.current=false;setCap(null);setBusy(false);setMine(null);setFallback(null);setError('');
    }
    function check(){
      invalidate();
      const n=epoch.current;
      if(!current(n))return;
      void get<unknown>(path+'/capability').then(v=>{
        const c=decodeStaffCapability(v);
        if(current(n)&&c.enabled)setCap({admin:adminMode&&c.admin,sla:adminMode&&c.sla});
      }).catch(()=>{});
    }
    check();
    document.addEventListener('visibilitychange',check);
    for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,invalidate);
    return ()=>{
      mounted.current=false;++epoch.current;flight.current=false;
      document.removeEventListener('visibilitychange',check);
      for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,invalidate);
    };
  },[token,adminMode]);
  async function load(){
    const n=epoch.current;
    if(!cap||flight.current||!current(n))return;
    flight.current=true;setBusy(true);setError('');setMine(null);setFallback(null);
    try{
      const fresh=decodeStaffCapability(await get<unknown>(path+'/capability'));
      if(!current(n))return;
      if(!fresh.enabled||cap.admin!==(adminMode&&fresh.admin)||cap.sla!==(adminMode&&fresh.sla)){setCap(null);return;}
      const own=decodeStaffQueue(await get<unknown>(path+'/mine'),'mine');
      if(!current(n))return;
      const shared=cap.admin?decodeStaffQueue(await get<unknown>('/api/admin/owner-attention/disputes/unassigned'),'admin_queue'):null;
      if(current(n)){setMine(own);setFallback(shared);}
    }catch{if(current(n))setError('Рабочая очередь недоступна. Повторите загрузку.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  if(!cap||getToken()!==token)return null;
  return <section className="card stack" aria-label="Назначенные споры">
    <b>Назначенные споры</b>
    <p className="note">Рабочие назначения не заменяют общую очередь модерации и не меняют права доступа.</p>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>{mine?'Обновить назначения':'Загрузить назначения'}</button>
    {busy&&<p role="status">Загрузка…</p>}{error&&<p role="alert" className="banner warn">{error}</p>}
    {mine&&<Queue title="Мои задачи" queue={mine}/>}
    {fallback&&<Queue title="Без действующего ответственного" queue={fallback}/>}
    {cap.admin&&cap.sla&&<OwnerDisputeSlaPanel token={token}/>}
  </section>;
}
function Queue({title,queue}:{title:string;queue:StaffQueue}){
  return <div className="stack">
    <div className="between"><b>{title}</b><span>{queue.items.length}{queue.truncated?'+':''}</span></div>
    {queue.truncated&&<span className="note">Показана только первая часть очереди.</span>}
    {!queue.items.length&&<p className="note">Нет задач в этой очереди.</p>}
    {queue.items.map(i=><a key={i.caseId} href={'#/admin/case/'+i.caseId} className="list-item">
      <div className="stack"><b>Спор №{i.number}</b><span className="note">Создан: {date(i.createdAt)}</span></div>
      <span className="pill">{labels[i.priority]}</span>
    </a>)}
  </div>;
}
