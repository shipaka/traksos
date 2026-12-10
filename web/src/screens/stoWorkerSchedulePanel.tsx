import {useEffect,useRef,useState} from 'react';
import {isUnchangedShift} from './stoResourceForm20261209.ts';
import {formatMinute,loadLabel,minuteInput,parseIntervals,type ScheduleDay} from './stoWorkerScheduleView.ts';
import type {ResourceView} from './stoResourceWorkspaceView.ts';
type Props={data:ResourceView;busy:boolean;submit:(path:string,body:unknown)=>Promise<void>};
const fmt=(ms:number|null)=>ms===null?'Неизвестно':(ms/3600000).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ч';
const dateLabel=(d:string)=>d.split('-').reverse().join('.');
export function StoWorkerSchedulePanel({data,busy,submit}:Props){
  const [workerId,setWorkerId]=useState(data.workers[0]?.id??'');
  const [date,setDate]=useState(data.schedules[0]?.days[0]?.day??'');
  const worker=data.workers.find(w=>w.id===workerId);
  const schedule=data.schedules.find(s=>s.workerId===workerId);
  const selected=schedule?.days.find(d=>d.day===date);
  return <section className="card stack" aria-label="Графики работников">
    <b>Рабочие смены и плановая нагрузка</b>
    <span className="note">Только этот филиал и оставшееся время от снимка. График не подтверждает явку, переработку или доступность в других филиалах.</span>
    {!data.workers.length?<span className="note">Нет работников с подтверждёнными полномочиями.</span>:<>
      <label>Работник<select className="field" disabled={busy} value={workerId} onChange={e=>setWorkerId(e.target.value)}>
        {data.workers.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
      </select></label>
      <label>Дата (МСК)<select className="field" disabled={busy} value={date} onChange={e=>setDate(e.target.value)}>
        {schedule?.days.map(d=><option key={d.day} value={d.day}>{dateLabel(d.day)} · {d.state==='work'?'Рабочий':d.state==='off'?'Выходной':'Не задан'}</option>)}
      </select></label>
      {selected&&worker&&schedule&&<>
        <div className="stack">
          <b>{loadLabel(selected)}</b>
          <div className="row" style={{justifyContent:'space-between'}}><span>Оставшаяся смена</span><b>{fmt(selected.shiftMs)}</b></div>
          <div className="row" style={{justifyContent:'space-between'}}><span>План ремонта</span><b>{fmt(selected.plannedMs)}</b></div>
          <div className="row" style={{justifyContent:'space-between'}}><span>Вне графика</span><b>{fmt(selected.outsideMs)}</b></div>
          {selected.shiftMs!==null&&selected.shiftMs>0&&<progress aria-label="Доля смены по плану" max={selected.shiftMs} value={Math.min(selected.shiftMs,selected.plannedMs)}/>}
        </div>
        <ShiftEditor key={JSON.stringify([data.periodId,worker.id,schedule.membershipId,selected.day,selected.revision,data.asOf])}
          day={selected} busy={busy} save={async(state,intervals)=>{
            await submit('/api/service/branch-resources/worker/schedule',{organizationId:data.organizationId,centerId:data.centerId,
              periodId:data.periodId,workerId:worker.id,expectedMembershipId:schedule.membershipId,
              requestId:crypto.randomUUID(),expectedRevision:selected.revision,day:selected.day,state,intervals});
          }}/>
      </>}
      <details>
        <summary>Плановая нагрузка работников на выбранную дату</summary>
        <div className="stack">
          {data.schedules.map(s=>{
            const d=s.days.find(x=>x.day===date);
            return d?<div key={s.workerId} className="stack"><b>{data.workers.find(w=>w.id===s.workerId)?.name}</b>
              <span>{loadLabel(d)} · план {fmt(d.plannedMs)} / смена {fmt(d.shiftMs)}</span>
              {d.outsideMs!==null&&d.outsideMs>0&&<span role="status">Вне графика: {fmt(d.outsideMs)}</span>}
            </div>:null;
          })}
          {data.assignments.some(a=>a.workerId===null)&&<span className="note">Есть назначения без подтверждённых полномочий работника; они не отнесены к индивидуальной нагрузке.</span>}
        </div>
      </details>
    </>}
  </section>;
}
function ShiftEditor({day,busy,save}:{day:ScheduleDay;busy:boolean;save:(state:'work'|'off',intervals:{fromMinute:number;untilMinute:number}[])=>Promise<void>}){
  const [state,setState]=useState<'work'|'off'|''>(day.state==='unknown'?'':day.state);
  const [intervals,setIntervals]=useState(day.intervals.map(i=>({from:formatMinute(i.fromMinute),until:formatMinute(i.untilMinute)})));
  const [error,setError]=useState('');
  const addInterval=useRef<HTMLButtonElement>(null);
  const focusAfterRemoval=useRef(false);
  useEffect(()=>{if(focusAfterRemoval.current){focusAfterRemoval.current=false;addInterval.current?.focus();}},[intervals]);
  const unchanged=isUnchangedShift(day,state,intervals);
  async function apply(){
    setError('');
    try{
      if(!day.canEdit||busy||!state)throw Error();
      if(unchanged)return;
      const parsed=state==='off'?[]:parseIntervals(intervals.map(i=>({fromMinute:minuteInput(i.from,false),untilMinute:minuteInput(i.until,true)})));
      if(state==='work'&&!parsed.length)throw Error();
      await save(state,parsed);
    }catch{setError('Проверьте интервалы: ЧЧ:ММ, без пересечений, окончание 24:00 допустимо.');}
  }
  if(!day.canEdit)return <span className="note">Редактирование недоступно: период полномочий или версия графика изменились.</span>;
  return <div className="stack">
    <b>Редактирование смены: {dateLabel(day.day)} (МСК)</b>
    <label>Тип дня<select className="field" value={state} disabled={busy} onChange={e=>{setState(e.target.value as 'work'|'off'|'');setError('');}}>
      <option value="">Не выбран</option><option value="work">Рабочий день</option><option value="off">Выходной</option>
    </select></label>
    {state==='work'&&<>
      <span className="note">Перерывы задаются промежутками между интервалами. Ночную смену внесите отдельно на каждую дату.</span>
      {intervals.map((i,n)=><div className="stack" key={n}>
        <label>Начало интервала {n+1} (МСК)<input className="field" placeholder="09:00" maxLength={5} value={i.from} disabled={busy} onChange={e=>setIntervals(xs=>xs.map((x,j)=>j===n?{...x,from:e.target.value}:x))}/></label>
        <label>Окончание интервала {n+1} (МСК)<input className="field" placeholder="18:00" maxLength={5} value={i.until} disabled={busy} onChange={e=>setIntervals(xs=>xs.map((x,j)=>j===n?{...x,until:e.target.value}:x))}/></label>
        <button className="btn ghost small" disabled={busy} onClick={()=>{focusAfterRemoval.current=true;setIntervals(xs=>xs.filter((_,j)=>j!==n));}}>Удалить интервал {n+1}</button>
      </div>)}
      <button ref={addInterval} className="btn ghost small" disabled={busy||intervals.length>=8} onClick={()=>setIntervals(xs=>[...xs,{from:'',until:''}])}>Добавить интервал</button>
    </>}
    {error&&<span role="alert" className="note">{error}</span>}
    {unchanged&&<span className="note">Нет изменений графика.</span>}
    <button className="btn" disabled={busy||!state||unchanged} onClick={apply}>Сохранить график</button>
  </div>;
}
