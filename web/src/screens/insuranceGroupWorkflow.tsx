import {useEffect,useRef,useState} from 'react';
import {get,post,getToken} from '../api.ts';
import {InsuranceGroupDraftPanel} from './insuranceGroupDraftPanel.tsx';
import {InsuranceGroupProgressPanel} from './insuranceGroupProgressPanel.tsx';
import {InsuranceGroupItemForm} from './insuranceGroupItemForm.tsx';
import {scopedInsuranceProgress,canPrepareGroupVehicle,type GarageVehicle} from './insuranceGroupWorkflowScope.ts';
import type {DraftReply,DraftPayload} from './insuranceGroupDraftActions.ts';
import type {CommonInsurance,ItemPayload,ItemReply} from './insuranceGroupItemActions.ts';

type Props={
  /** Only mount after a trusted server capability, current owner and fresh garage check. */
  enabled:boolean;maxVehicles:number;sessionKey:string;isCurrent:()=>boolean;
  garage:readonly GarageVehicle[];agents:readonly {id:string;name:string}[];
};
export function InsuranceGroupWorkflow(p:Props){
  if(!p.enabled)return null;
  return <GroupSession key={p.sessionKey} {...p}/>;
}
function GroupSession(p:Props){
  const token=useRef(getToken());
  const latest=useRef(p);latest.current=p;
  const alive=useRef(false),readEpoch=useRef(0),writing=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;readEpoch.current++;};},[]);
  const current=()=>alive.current&&!!token.current&&getToken()===token.current&&
    latest.current.enabled&&latest.current.sessionKey===p.sessionKey&&latest.current.isCurrent();
  const [draft,setDraft]=useState<DraftReply|null>(null);
  const draftRef=useRef<DraftReply|null>(null);
  const [raw,setRaw]=useState<unknown>(null);
  const rawRef=useRef<unknown>(null);
  const [loading,setLoading]=useState(false),[error,setError]=useState(false);
  const [selected,setSelected]=useState<string|null>(null);
  const selectedRef=useRef<string|null>(null);
  const [attempted,setAttempted]=useState(false);
  const attemptedRef=useRef(false);
  const [notice,setNotice]=useState('');
  const [common,setCommon]=useState<CommonInsurance>({agentId:'',firstName:'',lastName:'',middleName:''});
  const invalidate=()=>{rawRef.current=null;setRaw(null);};
  const close=()=>{selectedRef.current=null;setSelected(null);attemptedRef.current=false;setAttempted(false);};
  const refresh=async(d:DraftReply)=>{
    if(!current()||writing.current||draftRef.current!==d)return;
    const epoch=++readEpoch.current;
    invalidate();setLoading(true);setError(false);
    try{
      const next=await get<unknown>('/api/insurance/groups/'+d.id);
      if(!current()||epoch!==readEpoch.current||draftRef.current!==d)return;
      const view=scopedInsuranceProgress(d,next);
      if(!view)throw new Error('unconfirmed_group_scope');
      rawRef.current=next;setRaw(next);
      const active=view.items.find(row=>row.vehicleId===selectedRef.current);
      if(active?.state==='created')close();
    }catch{
      if(current()&&epoch===readEpoch.current)setError(true);
    }finally{
      if(current()&&epoch===readEpoch.current)setLoading(false);
    }
  };
  const createDraft=(payload:DraftPayload)=>{
    if(!current()||draftRef.current)throw new Error('stale_group_session');
    return post<unknown>('/api/insurance/groups',payload);
  };
  const created=(d:DraftReply)=>{
    if(!current()||draftRef.current)return;
    draftRef.current=d;setDraft(d);void refresh(d);
  };
  const prepare=(vehicleId:string)=>{
    const d=draftRef.current;
    if(!current()||!d||selectedRef.current||writing.current||
      !canPrepareGroupVehicle(d,rawRef.current,latest.current.garage,vehicleId))return;
    selectedRef.current=vehicleId;setSelected(vehicleId);setNotice('');
  };
  const submit=async(groupId:string,vehicleId:string,payload:ItemPayload)=>{
    const d=draftRef.current;
    if(!current()||writing.current||!d||d.id!==groupId||selectedRef.current!==vehicleId||
      !canPrepareGroupVehicle(d,rawRef.current,latest.current.garage,vehicleId))
      throw new Error('stale_group_item');
    writing.current=true;attemptedRef.current=true;setAttempted(true);
    readEpoch.current++;invalidate();setLoading(false);setError(false);
    try{
      const reply=await post<unknown>('/api/insurance/groups/'+groupId+'/items/'+vehicleId,payload);
      if(!current())throw new Error('stale_group_session');
      return reply;
    }finally{writing.current=false;}
  };
  const confirmed=(reply:ItemReply)=>{
    if(!current()||!draftRef.current)return;
    setNotice(reply.notification==='unknown'?'Заявка зарегистрирована; доставка уведомления агенту не подтверждена.':'Заявка зарегистрирована. Проверьте актуальный статус.');
    void refresh(draftRef.current);
  };
  if(!draft)return <InsuranceGroupDraftPanel enabled={p.enabled} sessionKey={p.sessionKey}
    maxVehicles={p.maxVehicles} garage={p.garage} isCurrent={current} createDraft={createDraft} onCreated={created}/>;
  const vehicle=p.garage.find(v=>v.id===selected);
  const labels=Object.fromEntries(p.garage.map(v=>[v.id,v.label]));
  return <div className="stack">
    {notice&&<div className="note" role="status">{notice}</div>}
    <InsuranceGroupProgressPanel groupId={draft.id} response={raw} loading={loading} error={error}
      vehicleLabels={labels} onRefresh={()=>void refresh(draft)} onPrepare={selected?undefined:prepare}/>
    {selected&&vehicle&&<InsuranceGroupItemForm sessionKey={p.sessionKey} groupId={draft.id} vehicleId={selected}
      vehicleLabel={vehicle.label} garageVehicle={vehicle.fields} agents={p.agents} common={common}
      onCommonChange={value=>{if(current())setCommon(value);}}
      eligible={canPrepareGroupVehicle(draft,raw,p.garage,selected)}
      isCurrent={()=>current()&&selectedRef.current===selected&&latest.current.garage.some(v=>v.id===selected)}
      submitItem={submit} onConfirmed={confirmed} onReconcile={()=>void refresh(draft)}/>}
    {selected&&!vehicle&&<div role="alert" className="note">Машина недоступна. Не отправляйте анкету повторно.</div>}
    {selected&&!attempted&&<button type="button" className="btn ghost" onClick={()=>{
      if(current()&&!attemptedRef.current&&!writing.current)close();
    }}>Вернуться к списку машин</button>}
    {selected&&attempted&&<span className="note">После попытки отправки сначала сверьте результат по этой машине.</span>}
  </div>;
}
