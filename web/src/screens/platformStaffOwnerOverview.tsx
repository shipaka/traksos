import {get} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {decodeStaffOverview,decodeStaffHistory,type OverviewState,type HistoryEvent} from './platformStaffHistoryView.ts';
import type {StaffRole} from './platformStaffView.ts';

const names:Record<StaffRole,string>={accountant:'Бухгалтер',analyst:'Аналитик',advertiser:'Рекламщик'};
const states:ReadonlyArray<{id:OverviewState;label:string}>=[
  {id:'active',label:'Принятые (всего)'},{id:'blocked',label:'Из них без доступа'},{id:'invited',label:'Ожидают'},{id:'expired',label:'Истекли'},{id:'ended',label:'Завершены'},
];
const labels:Record<HistoryEvent['type'],string>={invited:'Приглашение создано',accepted:'Назначение принято',ended:'Назначение завершено',expired:'Истёкшее приглашение закрыто'};
const format=(n:string)=>BigInt(n).toLocaleString('ru-RU');
export function PlatformStaffOwnerOverview({root,revision,busy,onSelect}:{root:string;revision:number;busy:boolean;onSelect:(state:OverviewState,role:StaffRole)=>void}){
  const read=usePrivateRead(async()=>decodeStaffOverview(await get<unknown>(root+'/manage/summary')),'staff-owner-overview:'+revision);
  return <section className="card stack"><h3>Сводка назначений</h3>
    <p className="note">Количество записей в реестре. «Из них без доступа» — часть принятых назначений, для которых аккаунт сейчас не соответствует условиям допуска. Это не статус входа или присутствия в сети.</p>
    {read.loading?<p role="status">Загружаем сводку…</p>:read.error?<><p role="alert">{read.error}</p><button className="btn ghost" onClick={()=>void read.reload()}>Повторить загрузку</button></>:read.data&&read.data.map(row=>
      <div className="card stack" key={row.role}><b>{names[row.role]}</b>
        <div className="row" style={{flexWrap:'wrap'}}>{states.map(s=>
          <button type="button" className="btn ghost" key={s.id} disabled={busy} onClick={()=>onSelect(s.id,row.role)}>
            {s.label}: {format(row[s.id])}
          </button>)}</div>
      </div>)}
  </section>;
}
export function PlatformStaffAssignmentHistory({root,id,role,revision}:{root:string;id:string;role:StaffRole;revision:number}){
  const path=root+'/manage/'+encodeURIComponent(id)+'/history';
  const read=usePrivateRead(async()=>decodeStaffHistory(await get<unknown>(path),id,role),path+':'+role+':'+revision);
  return <section className="stack" aria-label="История назначения"><h4>История назначения</h4>
    {read.loading?<p role="status">Загружаем историю…</p>:read.error?<><p role="alert">{read.error}</p><button className="btn ghost" onClick={()=>void read.reload()}>Повторить загрузку</button></>:read.data&&<>
      {read.data.coverage==='partial'&&<p role="status" className="note">История неполная: часть записей отсутствует или не соответствует назначению. Показаны только распознанные события.</p>}
      {!read.data.events.length&&<p className="empty">Подтверждённых записей нет.</p>}
      <ol className="stack">{read.data.events.map(e=><li key={e.type}>
        <b>{labels[e.type]}</b><div>{e.actor==='owner'?'Владелец платформы':'Сотрудник'}</div>
        <small>{new Date(e.at).toLocaleString('ru-RU')}</small>
      </li>)}</ol>
    </>}
  </section>;
}
