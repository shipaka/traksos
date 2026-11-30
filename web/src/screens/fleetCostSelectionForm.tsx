import {useState,useRef,useEffect} from 'react';
import {getToken} from '../api.ts';
import {buildFleetCostSelection,fleetCostSelectionScope,type FleetCostSelection,type FleetCostVehicleOption,type FleetCostWindow} from './fleetCostSelection.ts';

type Props={enabled:boolean;sessionKey:string;isCurrent:()=>boolean;vehicles:readonly FleetCostVehicleOption[];
  busy:boolean;onSubmit:(selection:FleetCostSelection)=>void};
export function FleetCostSelectionForm(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken())return null;
  return <SelectionSession key={fleetCostSelectionScope(p.sessionKey,p.vehicles)} {...p}/>;
}
function SelectionSession(p:Props){
  const token=useRef(getToken());
  const invalid=useRef(false);
  const [hidden,setHidden]=useState(false);
  const [ids,setIds]=useState<string[]>([]);
  const [periods,setPeriods]=useState<[FleetCostWindow,FleetCostWindow]>([
    {from:'',toExclusive:''},{from:'',toExclusive:''}
  ]);
  useEffect(()=>{
    const hide=()=>{invalid.current=true;setHidden(true);setIds([]);};
    window.addEventListener('traksos-auth-external-change',hide);
    window.addEventListener('traksos-auth-expired',hide);
    return()=>{window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const current=()=>!invalid.current&&!!token.current&&token.current===getToken()&&p.enabled&&p.isCurrent();
  const allowed=p.vehicles.map(v=>v.id);
  const selection=buildFleetCostSelection(ids,allowed,periods);
  const changeDate=(i:number,key:keyof FleetCostWindow,value:string)=>{
    setPeriods(prev=>i===0?[{...prev[0],[key]:value},prev[1]]:[prev[0],{...prev[1],[key]:value}]);
  };
  if(hidden||!current())return null;
  return <section className="card stack" aria-label="Периоды сравнения расходов">
    <b>Сравнение расходов автопарка</b>
    <span className="note">Выберите до 100 машин и два равных непересекающихся периода, максимум 366 дней каждый. Дата окончания не входит в период.</span>
    <form className="stack" onSubmit={e=>{e.preventDefault();if(!p.busy&&current()){
      const fresh=buildFleetCostSelection(ids,p.vehicles.map(v=>v.id),periods);
      if(fresh)p.onSubmit(fresh);
    }}}>
      <fieldset disabled={p.busy} className="stack">
        <legend>Машины из гаража</legend>
        {p.vehicles.length===0&&<span className="note">Нет доступных машин.</span>}
        {p.vehicles.map(v=><label key={v.id}>
          <input type="checkbox" checked={ids.includes(v.id)} disabled={!ids.includes(v.id)&&ids.length>=100}
            onChange={e=>{const checked=e.currentTarget.checked;
              setIds(prev=>checked?(prev.includes(v.id)||prev.length>=100?prev:[...prev,v.id]):prev.filter(id=>id!==v.id));
            }}/> {v.label}
        </label>)}
        <span className="note">Выбрано: {ids.length} из 100</span>
      </fieldset>
      {periods.map((w,i)=><fieldset key={i} disabled={p.busy} className="stack">
        <legend>{i===0?'Первый период':'Второй период'}</legend>
        <label>Начало <input type="date" value={w.from} onChange={e=>changeDate(i,'from',e.currentTarget.value)}/></label>
        <label>Окончание (не включительно) <input type="date" value={w.toExclusive} onChange={e=>changeDate(i,'toExclusive',e.currentTarget.value)}/></label>
      </fieldset>)}
      {!selection&&<span className="note">Для отчёта нужны машины и два корректных периода одинаковой длительности.</span>}
      <button type="submit" className="btn primary" disabled={!selection||p.busy}>{p.busy?'Загрузка…':'Сравнить расходы'}</button>
    </form>
  </section>;
}
