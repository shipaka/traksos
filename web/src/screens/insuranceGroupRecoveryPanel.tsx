import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {decodeInsuranceRecoveryPage,type RecoveryPage,type RecoveryGroup} from './insuranceGroupRecoveryView.ts';

type Props={enabled:boolean;sessionKey:string;isCurrent:()=>boolean;onSelect:(group:RecoveryGroup)=>void};
/** Only mount from the current owner workflow after a trusted capability.
 * Selection opens a read-only reconciliation step in the parent; it must
 * fetch current group progress before offering any explicit item action.
 */
export function InsuranceGroupRecoveryPanel(p:Props){
  return p.enabled?<RecoverySession key={p.sessionKey} {...p}/>:null;
}
function RecoverySession(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken());
  const alive=useRef(false),epoch=useRef(0),busy=useRef(false);
  const [page,setPage]=useState<RecoveryPage|null>(null);
  const [loading,setLoading]=useState(false),[error,setError]=useState(false);
  const current=()=>alive.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.sessionKey===p.sessionKey&&latest.current.isCurrent();
  const load=async(before:string|null)=>{
    if(!current()||busy.current)return;
    const seq=++epoch.current;busy.current=true;setPage(null);setLoading(true);setError(false);
    try{
      const raw=await get<unknown>('/api/insurance/groups'+(before?'?before='+encodeURIComponent(before):''));
      if(!current()||epoch.current!==seq)return;
      const next=decodeInsuranceRecoveryPage(raw,before);
      if(!next)throw new Error('invalid_recovery_page');
      setPage(next);
    }catch{if(current()&&epoch.current===seq)setError(true);}
    finally{if(epoch.current===seq){busy.current=false;if(current())setLoading(false);}}
  };
  useEffect(()=>{alive.current=true;void load(null);return()=>{alive.current=false;epoch.current++;busy.current=false;};},[]);
  const select=(groupId:string)=>{
    const group=page?.items.find(row=>row.id===groupId);
    if(current()&&!busy.current&&group)latest.current.onSelect(group);
  };
  return <section className="card stack">
    <strong>Ранее созданные группы</strong>
    <div className="note">Открытие группы не отправляет анкеты, не оформляет полисы и не списывает деньги.</div>
    <button type="button" className="btn ghost" disabled={loading} onClick={()=>void load(null)}>Обновить список</button>
    {loading&&<span role="status">Загружаем группы…</span>}
    {error&&<span role="alert" className="note">Не удалось получить группы. Обновите список перед продолжением.</span>}
    {page&&!loading&&!error&&page.items.length===0&&<div className="note">На этой странице нет групп.</div>}
    {page&&!loading&&!error&&page.items.map(row=><button type="button" key={row.id} className="btn ghost" onClick={()=>select(row.id)}>
      {new Date(row.createdAt).toLocaleString('ru-RU')} · машин: {row.vehicleCount}
    </button>)}
    {page?.nextCursor&&!loading&&!error&&<button type="button" className="btn ghost" onClick={()=>void load(page.nextCursor)}>Более ранние группы</button>}
  </section>;
}
