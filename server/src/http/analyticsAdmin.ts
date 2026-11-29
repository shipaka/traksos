import {bad,forbidden,type Router,type Ctx} from './router.ts';
import {AnalyticsObservationReport} from '../services/analyticsObservationReport.ts';
import type {Db} from '../db/index.ts';

const day=86400000;
const minSessions=5;
// Provisional, deliberately coarse admin preview. Not anonymization and not
// approved for external export. Fixed non-overlapping completed UTC weeks only.
function band(n:number):string|null{
  if(n===0) return '0';
  if(n<5) return null;
  if(n<10) return '5-9';
  if(n<20) return '10-19';
  if(n<50) return '20-49';
  if(n<100) return '50-99';
  if(n<500) return '100-499';
  return '500+';
}
function week(query:URLSearchParams,now:Date){
  const key=query.get('week');
  if([...query.keys()].some(k=>k!=='week')||query.getAll('week').length!==1||
    !key||!/^\d{4}-\d{2}-\d{2}$/.test(key))
    throw bad('analytics_period','Укажите понедельник завершённой недели (ГГГГ-ММ-ДД, UTC)');
  const from=new Date(key+'T00:00:00.000Z');
  const ts=from.getTime();
  if(!Number.isFinite(ts)||from.toISOString().slice(0,10)!==key||from.getUTCDay()!==1||
      ts+7*day>now.getTime()||ts<now.getTime()-90*day)
    throw bad('analytics_period','Неделя должна быть завершённой и входить в последние 90 дней');
  return {from,to:new Date(ts+7*day)};
}
export function registerAnalyticsAdmin(r:Router,db:Db,now:()=>Date=()=>new Date()){
  const report=new AnalyticsObservationReport(db);
  r.get('/api/admin/analytics/weekly',['admin'],async(c:Ctx)=>{
    // Defence in depth: no moderator or unauthenticated direct invocation.
    if(!c.user?.roles.includes('admin')) throw forbidden();
    const p=week(c.query,now());
    const raw=await report.summarize(p);
    const rows=raw.rows.filter(x=>x.sessions>=minSessions).map(({serviceId,...counts})=>({
      serviceId,
      bands:Object.fromEntries(Object.entries(counts).map(([k,n])=>[k,band(n)])),
    }));
    // Never return unsuppressed totals, hidden service IDs or a hidden-row count.
    return {
      methodology:'weekly-preview-v1',
      from:raw.from,toExclusive:raw.toExclusive,timezone:'UTC',
      minimumSessions:minSessions,businessOutcomesMeasured:false,
      status:rows.length?'visible_groups':'no_visible_groups',
      rows,
      limitations:'Наблюдения не равны заказам или числу людей. Малые группы скрыты; null — значение скрыто. Нет видимых групп не означает отсутствие спроса. Только предварительный внутренний отчёт.',
    };
  });
}
