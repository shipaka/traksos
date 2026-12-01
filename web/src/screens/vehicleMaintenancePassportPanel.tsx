import {useEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {VehicleTechnicalHistoryPanel,type TechnicalHistoryCapability} from './vehicleTechnicalHistoryPanel.tsx';
import {FleetComponentReplacementPanel} from './fleetComponentReplacementPanel.tsx';
import {decodePassportPage,decodePassportDetail,passportKey,passportListPath,type PassportCursor,type PassportRow,type PassportDetail} from './vehicleMaintenancePassportView.ts';

type Props={enabled:boolean;sessionKey:string;vehicleId:string;isCurrent:()=>boolean;technicalHistory?:TechnicalHistoryCapability;componentHistory?:{enabled:boolean;organizationId:string;isCurrent:()=>boolean}};
const names:Record<string,string>={service:'Грузовое СТО',electric:'Электрика',diag:'Диагностика',air:'Пневматика',autonomy:'Автономка',tyre:'Шины',hydraulics:'Гидравлика',tow:'Эвакуация',consult:'Консультация',ecu:'ЭБУ'};
const results:Record<string,string>={solved:'Неисправность устранена',cause_found:'Причина найдена',not_found:'Причина не установлена',unknown:'Результат не указан',not_applicable:'Услуга завершена',booking_closed:'Запись СТО закрыта'};
const limit=25;
export function VehicleMaintenancePassportPanel(p:Props){
  if(!p.enabled||!p.isCurrent())return null;
  return <PassportSession key={p.sessionKey+':'+p.vehicleId} {...p}/>;
}
function PassportSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),alive=useRef(false),invalid=useRef(false),lock=useRef(false);
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [loaded,setLoaded]=useState(false),[rows,setRows]=useState<PassportRow[]>([]);
  const [cursor,setCursor]=useState<PassportCursor|null>(null);
  const [detail,setDetail]=useState<{key:string;data:PassportDetail}|null>(null);
  const current=()=>alive.current&&!invalid.current&&!!token.current&&getToken()===token.current&&
    latest.current.enabled&&latest.current.vehicleId===p.vehicleId&&latest.current.sessionKey===p.sessionKey&&latest.current.isCurrent();
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{invalid.current=true;setHidden(true);setRows([]);setDetail(null);};
    window.addEventListener('traksos-auth-external-change',hide);
    window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const fail=()=>{setRows([]);setDetail(null);setCursor(null);setLoaded(false);setError(true);};
  const load=async(append:boolean)=>{
    if(lock.current||!current()||(append&&!cursor))return;
    lock.current=true;setBusy(true);setError(false);setDetail(null);
    if(!append){setRows([]);setCursor(null);setLoaded(false);}
    try{
      const next=await get<unknown>(passportListPath(p.vehicleId,limit,append?cursor:null));
      if(!current())return;
      const page=decodePassportPage(next,p.vehicleId,limit,append?cursor:null);
      if(!page)throw new Error('invalid_passport');
      const merged=append?[...rows]:[];
      const seen=new Set(merged.map(passportKey));
      for(const row of page.items)if(!seen.has(passportKey(row))){merged.push(row);seen.add(passportKey(row));}
      if(append&&page.nextCursor&&merged.length===rows.length)throw new Error('stalled_passport');
      setRows(merged);setCursor(page.nextCursor);setLoaded(true);
    }catch{if(current())fail();}
    finally{lock.current=false;if(current())setBusy(false);}
  };
  const open=async(row:PassportRow)=>{
    if(lock.current||!current())return;
    lock.current=true;setBusy(true);setDetail(null);setError(false);
    try{
      const base='/api/vehicles/'+encodeURIComponent(p.vehicleId)+'/maintenance-passport';
      const value=await get<unknown>(base+'/'+row.source+'/'+encodeURIComponent(row.id));
      if(!current())return;
      const data=decodePassportDetail(value,p.vehicleId,row);
      if(!data)throw new Error('invalid_passport_detail');
      setDetail({key:passportKey(row),data});
    }catch{if(current())fail();}
    finally{lock.current=false;if(current())setBusy(false);}
  };
  if(hidden||invalid.current||!token.current||token.current!==getToken()||!p.isCurrent())return null;
  return <section className="card stack" aria-label="Паспорт обслуживания">
    <b>Паспорт обслуживания</b>
    <span className="note">Закрытые записи TrakSOS по этой машине. Это не полная история ремонта и не подтверждение оплаты.</span>
    <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void load(false)}>{loaded?'Обновить историю':'Загрузить историю'}</button>
    {busy&&<span role="status">Загрузка…</span>}
    {error&&<span role="alert">Не удалось проверить историю. Обновите список, чтобы повторно проверить доступ.</span>}
    {loaded&&rows.length===0&&<span className="note">Доступных закрытых записей пока нет.</span>}
    {rows.map(row=><div className="stack" key={passportKey(row)}>
      <button type="button" className="btn ghost" disabled={busy} aria-expanded={detail?.key===passportKey(row)}
        onClick={()=>detail?.key===passportKey(row)?setDetail(null):void open(row)}>
        {names[row.service]??'Услуга'} · {new Date(row.finishedAt).toLocaleDateString('ru-RU')}
      </button>
      <span>{results[row.outcome]}</span>
      {detail?.key===passportKey(row)&&<div className="stack">
        {detail.data.recordedWorkCategories.length?<><b>Записанные категории работ СТО</b><ul>{detail.data.recordedWorkCategories.map(c=><li key={c}>{c}</li>)}</ul><span className="note">Перечень может быть неполным.</span></>:<span className="note">Подробный перечень работ недоступен.</span>}
        {detail.data.billedMinutes!==null&&<span>Расчётное время по подтверждённому счёту: {detail.data.billedMinutes} мин. Это не фактическое время ремонта.</span>}
        <span className="note">Подтверждённые установленные запчасти, пробег и документы пока недоступны.</span>
      </div>}
    </div>)}
    {cursor&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>void load(true)}>Показать ещё</button>}
    {p.technicalHistory?.enabled&&<VehicleTechnicalHistoryPanel {...p.technicalHistory} sessionKey={p.sessionKey} vehicleId={p.vehicleId}
      isCurrent={()=>p.isCurrent()&&p.technicalHistory?.isCurrent()===true}/>}
    {!p.technicalHistory?.enabled&&p.componentHistory?.enabled&&<FleetComponentReplacementPanel enabled={true} organizationId={p.componentHistory.organizationId}
      sessionKey={p.sessionKey} vehicleId={p.vehicleId} isCurrent={()=>p.isCurrent()&&p.componentHistory?.isCurrent()===true}/>}
  </section>;
}
