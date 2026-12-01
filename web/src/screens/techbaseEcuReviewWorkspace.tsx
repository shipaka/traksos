import { useState } from 'react';
import { get,post } from '../api.ts';
import { useReviewSession } from './techbaseEcuReviewSession.ts';
import { readAdminReviewStatus,reviewUuid,reviewReason,type AdminReviewStatus } from './techbaseEcuReviewView.ts';
import { readIndexTransition,type IndexDetail } from './techbaseEcuAdminView.ts';
const root='/api/admin/techbase/ecu-review';
const labels={pending:'На проверке',approved:'Одобрено',rejected:'Отклонено',withdrawn:'Отозвано'};
export function EcuAdminReviewActions({detail,parentBusy,onChanged}:{detail:IndexDetail;parentBusy:boolean;onChanged:()=>void}){
  const [status,setStatus]=useState<AdminReviewStatus|null>(null),[reviewer,setReviewer]=useState(''),[reason,setReason]=useState(''),[confirm,setConfirm]=useState(false);
  const session=useReviewSession(()=>{setStatus(null);setReviewer('');setReason('');setConfirm(false);});
  const busy=parentBusy||session.busy;
  function refresh(){
    setStatus(null);setConfirm(false);
    void session.run(async live=>{
      const data=await get<unknown>(root+'/status/'+encodeURIComponent(detail.id));if(!live())return;
      const s=readAdminReviewStatus(data,detail);if(!s)throw Error('review_status_changed');
      setStatus(s);
    });
  }
  function mutate(action:'assign'|'publish'|'withdraw'){
    if(!status||busy||!confirm||!reviewReason(reason))return;
    const note=reason.trim();
    const input=action==='assign'&&status.canAssign&&reviewUuid(reviewer)&&reviewer.toLowerCase()!==detail.authorId?
      {snapshotId:detail.id,digest:detail.digest,reviewerId:reviewer,expectedGeneration:detail.generation,reason:note}:
      action==='publish'&&status.canPublish?{id:detail.id,digest:detail.digest,expectedGeneration:detail.generation,reason:note}:
      action==='withdraw'&&status.task&&['pending','approved'].includes(status.task.state)?
        {id:status.task.id,expectedRevision:status.task.revision,reason:note}:null;
    if(!input)return;
    void session.run(async live=>{
      setStatus(null);setConfirm(false);setReason('');setReviewer('');
      const path=action==='assign'?root+'/assign':action==='publish'?'/api/admin/techbase/ecu-index/publish':'/api/techbase/ecu-review/withdraw';
      const x=await post<unknown>(path,input);if(!live())return;
      if(action==='publish'){if(!readIndexTransition(x,detail,'publish'))throw Error('invalid_publish_ack');}
      else{
        if(!x||typeof x!=='object'||!('id' in x)||!reviewUuid(x.id)||!('state' in x)||!('revision' in x)||
          (action==='assign'?(x.state!=='pending'||x.revision!==1):
            (x.id!==status.task?.id||x.state!=='withdrawn'||x.revision!==(status.task?.revision??0)+1)))throw Error('invalid_review_ack');
      }
      onChanged();
    });
  }
  return <div className="card stack">
    <h3>Независимая проверка</h3>
    <button className="btn ghost small" disabled={busy} onClick={refresh}>Проверить состояние рецензирования</button>
    {status&&<>
      <p>Права на источники подтверждены: {status.eligibleRows} / {status.totalRows}</p>
      <p>{status.task?labels[status.task.state]+' · до '+status.task.expiresAt.slice(0,10):'Рецензент ещё не назначен'}</p>
      {status.task&&<span className="note">ID рецензента: {status.task.reviewerId}</span>}
      {status.canAssign&&<label className="stack">ID допущенного специалиста<input className="field" maxLength={36} disabled={busy} value={reviewer} onChange={e=>{setReviewer(e.target.value);setConfirm(false);}}/></label>}
      <label className="stack">Основание<textarea className="field" maxLength={500} disabled={busy} value={reason} onChange={e=>{setReason(e.target.value);setConfirm(false);}}/></label>
      <label><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/> Подтверждаю действие с указанной версией</label>
      {status.canAssign&&<button className="btn ghost" disabled={busy||!confirm||!reviewReason(reason)||!reviewUuid(reviewer)||reviewer.toLowerCase()===detail.authorId} onClick={()=>mutate('assign')}>Назначить проверку</button>}
      {status.canPublish&&<button className="btn" disabled={busy||!confirm||!reviewReason(reason)} onClick={()=>mutate('publish')}>Опубликовать проверенную версию</button>}
      {status.task&&['pending','approved'].includes(status.task.state)&&<button className="btn ghost" disabled={busy||!confirm||!reviewReason(reason)} onClick={()=>mutate('withdraw')}>Отозвать задание / заключение</button>}
      {!status.canPublish&&<p className="note">Публикация недоступна до действующего независимого заключения и подтверждения всех источников.</p>}
    </>}
    {session.error&&<p className="banner warn" role="alert">{session.error} Обновите основной список снимков.</p>}
  </div>;
}
