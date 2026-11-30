import {useEffect,useRef,useState} from 'react';
import {get,post,getToken} from '../api.ts';
import {InsuranceGroupDraftPanel} from './insuranceGroupDraftPanel.tsx';
import {InsuranceGroupProgressPanel} from './insuranceGroupProgressPanel.tsx';
import {InsuranceGroupRecoveryPanel} from './insuranceGroupRecoveryPanel.tsx';
import type {RecoveryGroup} from './insuranceGroupRecoveryView.ts';
import {InsuranceGroupItemForm} from './insuranceGroupItemForm.tsx';
import {scopedInsuranceProgress,canPrepareGroupVehicle,recoveredGroupScope,canPrepareRecoveredVehicle,type GarageVehicle} from './insuranceGroupWorkflowScope.ts';
import {canLeaveInsuranceGroup,type DraftReply,type DraftPayload} from './insuranceGroupDraftActions.ts';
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
  const [entry,setEntry]=useState<'choose'|'new'|'saved'>('choose');
  const entryRef=useRef<'choose'|'new'|'saved'>('choose');
  const [recovery,setRecovery]=useState<RecoveryGroup|null>(null);
  const recoveryRef=useRef<RecoveryGroup|null>(null),recoveryBusy=useRef(false);
  const recovered=useRef(false);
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
      if(!view||(recovered.current&&view.items.some(row=>row.vehicleId&&latest.current.garage.filter(v=>v.id===row.vehicleId).length!==1)))
        throw new Error('unconfirmed_group_scope');
      rawRef.current=next;setRaw(next);
      const active=view.items.find(row=>row.vehicleId===selectedRef.current);
      if(active?.state==='created')close();
    }catch{
      if(current()&&epoch===readEpoch.current)setError(true);
    }finally{
      if(current()&&epoch===readEpoch.current)setLoading(false);
    }
  };
  const canPrepare=(d:DraftReply,data:unknown,garage:readonly GarageVehicle[],vehicleId:string)=>
    recovered.current?canPrepareRecoveredVehicle(d,data,garage,vehicleId):canPrepareGroupVehicle(d,data,garage,vehicleId);
  const openSaved=async(group:RecoveryGroup)=>{
    if(!current()||entryRef.current!=='saved'||draftRef.current||recoveryBusy.current||writing.current)return;
    const seq=++readEpoch.current;
    recoveryRef.current=group;setRecovery(group);recoveryBusy.current=true;
    invalidate();setLoading(true);setError(false);
    try{
      const data=await get<unknown>('/api/insurance/groups/'+group.id);
      if(!current()||seq!==readEpoch.current||recoveryRef.current!==group||draftRef.current)return;
      const result=recoveredGroupScope(group,data,latest.current.garage);
      if(!result)throw new Error('unconfirmed_recovery_scope');
      if(result.draft){
        recovered.current=true;draftRef.current=result.draft;setDraft(result.draft);
        recoveryRef.current=null;setRecovery(null);
      }
      rawRef.current=data;setRaw(data);
    }catch{if(current()&&seq===readEpoch.current)setError(true);}
    finally{if(seq===readEpoch.current){recoveryBusy.current=false;if(current())setLoading(false);}}
  };
  const returnToSaved=()=>{
    if(!current()||draftRef.current||writing.current)return;
    readEpoch.current++;recoveryBusy.current=false;recoveryRef.current=null;setRecovery(null);
    invalidate();setLoading(false);setError(false);
  };
  const resetGroup=()=>{
    if(!current()||recoveryBusy.current||
      !canLeaveInsuranceGroup(selectedRef.current,writing.current,loading,attemptedRef.current))return;
    readEpoch.current++;draftRef.current=null;setDraft(null);
    recoveryRef.current=null;setRecovery(null);recovered.current=false;
    invalidate();setLoading(false);setError(false);setNotice('');
    setCommon({agentId:'',firstName:'',lastName:'',middleName:''});
    entryRef.current='choose';setEntry('choose');
  };
  const choose=(next:'new'|'saved')=>{
    if(!current()||entryRef.current!=='choose')return;
    entryRef.current=next;setEntry(next);
  };
  const createDraft=(payload:DraftPayload)=>{
    if(!current()||entryRef.current!=='new'||draftRef.current)throw new Error('stale_group_session');
    return post<unknown>('/api/insurance/groups',payload);
  };
  const created=(d:DraftReply)=>{
    if(!current()||entryRef.current!=='new'||draftRef.current)return;
    draftRef.current=d;setDraft(d);void refresh(d);
  };
  const prepare=(vehicleId:string)=>{
    const d=draftRef.current;
    if(!current()||!d||selectedRef.current||writing.current||
      !canPrepare(d,rawRef.current,latest.current.garage,vehicleId))return;
    selectedRef.current=vehicleId;setSelected(vehicleId);setNotice('');
  };
  const submit=async(groupId:string,vehicleId:string,payload:ItemPayload)=>{
    const d=draftRef.current;
    if(!current()||writing.current||!d||d.id!==groupId||selectedRef.current!==vehicleId||
      !canPrepare(d,rawRef.current,latest.current.garage,vehicleId))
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
  const labels=Object.fromEntries(p.garage.map(v=>[v.id,v.label]));
  if(!draft&&entry==='choose')return <section className="card stack">
    <strong>Групповое страхование автопарка</strong>
    <button type="button" className="btn" onClick={()=>choose('new')}>Создать новую группу</button>
    <button type="button" className="btn ghost" onClick={()=>choose('saved')}>Открыть ранее созданную группу</button>
  </section>;
  if(!draft&&entry==='saved'){
    if(recovery){
      const valid=recoveredGroupScope(recovery,raw,p.garage);
      return <div className="stack">
        <button type="button" className="btn ghost" onClick={returnToSaved}>К списку групп</button>
        <InsuranceGroupProgressPanel groupId={recovery.id} response={valid?raw:null} loading={loading}
          error={error||(!loading&&!valid)} vehicleLabels={labels} onRefresh={()=>void openSaved(recovery)}/>
        {valid&&!valid.draft&&<span className="note">Часть машин недоступна. Группа открыта только для просмотра; новые анкеты из неё не отправляются.</span>}
      </div>;
    }
    return <div className="stack">
      <button type="button" className="btn ghost" onClick={()=>{
        if(current()&&!recoveryBusy.current&&!draftRef.current){entryRef.current='choose';setEntry('choose');}
      }}>Назад</button>
      <InsuranceGroupRecoveryPanel enabled={p.enabled} sessionKey={p.sessionKey} isCurrent={current}
        onSelect={group=>void openSaved(group)}/>
    </div>;
  }
  if(!draft)return <InsuranceGroupDraftPanel enabled={p.enabled} sessionKey={p.sessionKey}
    maxVehicles={p.maxVehicles} garage={p.garage} isCurrent={current} createDraft={createDraft} onCreated={created}
    onBack={resetGroup}/>;
  const vehicle=p.garage.find(v=>v.id===selected);
  const view=scopedInsuranceProgress(draft,raw);
  const visible=!recovered.current||!!view&&!view.items.some(row=>row.vehicleId&&p.garage.filter(v=>v.id===row.vehicleId).length!==1);
  const recoveredReadOnly=recovered.current&&(!view||view.unavailable>0||
    draft.vehicleIds.some(id=>p.garage.filter(v=>v.id===id).length!==1));
  return <div className="stack">
    {canLeaveInsuranceGroup(selected,false,loading,attempted)&&<button type="button" className="btn ghost" onClick={resetGroup}>К списку групп</button>}
    {notice&&<div className="note" role="status">{notice}</div>}
    <InsuranceGroupProgressPanel groupId={draft.id} response={visible?raw:null} loading={loading} error={error||(!loading&&!visible)}
      vehicleLabels={labels} onRefresh={()=>void refresh(draft)} onPrepare={selected||recoveredReadOnly?undefined:prepare}/>
    {recoveredReadOnly&&view&&<span className="note">Отправка недоступна, пока состав сохранённой группы не подтверждён полностью.</span>}
    {selected&&vehicle&&<InsuranceGroupItemForm sessionKey={p.sessionKey} groupId={draft.id} vehicleId={selected}
      vehicleLabel={vehicle.label} garageVehicle={vehicle.fields} agents={p.agents} common={common}
      onCommonChange={value=>{if(current())setCommon(value);}}
      eligible={canPrepare(draft,raw,p.garage,selected)}
      isCurrent={()=>current()&&selectedRef.current===selected&&latest.current.garage.some(v=>v.id===selected)}
      submitItem={submit} onConfirmed={confirmed} onReconcile={()=>void refresh(draft)}/>}
    {selected&&!vehicle&&<div role="alert" className="note">Машина недоступна. Не отправляйте анкету повторно.</div>}
    {selected&&!attempted&&<button type="button" className="btn ghost" onClick={()=>{
      if(current()&&!attemptedRef.current&&!writing.current)close();
    }}>Вернуться к списку машин</button>}
    {selected&&attempted&&<span className="note">После попытки отправки сначала сверьте результат по этой машине.</span>}
  </div>;
}
