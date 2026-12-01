import {usePrivateRead} from './privateRead20261124.ts';
import {reportApi as api} from './fleetDriverReportApi.ts';
import {statusLabels,urgencyLabels,type ReportStatus} from './fleetDriverReportModel.ts';

function waiting(minutes:number|null){
  if(minutes===null)return 'Время неизвестно';
  if(minutes<60)return minutes+' мин';
  if(minutes<1440)return Math.floor(minutes/60)+' ч '+minutes%60+' мин';
  return Math.floor(minutes/1440)+' дн. '+Math.floor(minutes%1440/60)+' ч';
}
export function FleetReportAttentionPanel({org,vehicle,refreshKey,select}:{
  org:string;vehicle:string;refreshKey:string;select:(status:ReportStatus)=>void;
}){
  const read=usePrivateRead(()=>api.attention(org,vehicle),JSON.stringify([org,vehicle,refreshKey]));
  return <section className="card stack">
    <h4>Технические обращения: требуют внимания</h4>
    {read.loading?<p role="status">Проверяем очередь…</p>:read.error?<p role="alert">{read.error}</p>:
      read.data&&<>
        {read.data.counts.map(c=><button type="button" className="btn ghost" key={c.status} onClick={()=>select(c.status)}>
          {statusLabels[c.status]}: {c.total} · требуют вашего действия: {c.needsAction} · срочные по оценке водителя: {c.urgent}
        </button>)}
        {!read.data.items.length&&<p>Нет доступных открытых сообщений.</p>}
        {read.data.items.map(item=><div className="card stack" key={item.id}>
          <strong>{statusLabels[item.status]} · {urgencyLabels[item.reportedUrgency]}</strong>
          <p>В текущем состоянии: {waiting(item.waitingMinutes)}</p>
          {item.needsAction&&<p>Требуется ваше действие</p>}
          <button type="button" className="btn ghost" onClick={()=>select(item.status)}>Открыть очередь этого состояния</button>
        </div>)}
        {read.data.truncated&&<p className="note">Показаны первые 20 сообщений; счётчики учитывают всю разрешённую очередь.</p>}
        <p className="note">Состояние на {new Date(read.data.asOf).toLocaleString('ru-RU')}. Возраст состояния не является гарантированным сроком ответа.</p>
      </>}
    <button className="btn ghost" type="button" onClick={()=>void read.reload()}>Обновить очередь</button>
    <p className="note">Срочность указана водителем, не подтверждена диагностикой. Уведомления push пока не подключены.</p>
  </section>;
}
