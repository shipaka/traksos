import { useMe, Back } from '../ui.tsx';
import { get, getToken, rub } from '../api.ts';
import { usePrivateRead } from './privateRead20261124.ts';
import { learningRole } from './platformIntro.tsx';

type Example={amount:number;fee:number;total:number;partnerReceives?:number;title:string;formula:string};
type Guide={role:string;title:string;cap:number;paragraphs:{title:string;text:string}[];examples:Example[];referralHistoryNote?:string;plannedVisitNote?:string;paymentReviewNote?:string;settlementStatusNote?:string;
  rules:{clientSharePct:number;referralDays:number;welcome:number;clientSpendCapPct:number;spendCapPct:number;performerReward:number;performerJobs:number;serviceReward:number;ttlDays:number}};
// A successful HTTP response can still be malformed. Do not lose the entire Help page
// or present invented financial terms when the expected guide is unavailable.
function isRenderableGuide(value:unknown):value is Guide {
  if(!value||typeof value!=='object')return false;
  const guide=value as Partial<Guide>;
  const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v);
  return typeof guide.role==='string'&&typeof guide.title==='string'&&
    Array.isArray(guide.paragraphs)&&guide.paragraphs.every(p=>p&&typeof p.title==='string'&&typeof p.text==='string')&&
    Array.isArray(guide.examples)&&guide.examples.every(e=>e&&typeof e.title==='string'&&typeof e.formula==='string'&&
      number(e.amount)&&number(e.fee)&&number(e.total)&&(e.partnerReceives==null||number(e.partnerReceives)))&&
    [guide.referralHistoryNote,guide.plannedVisitNote,guide.paymentReviewNote,guide.settlementStatusNote].every(note=>note==null||typeof note==='string');
}

/** Server-calculated, role-limited values: identical data powers economics and published offer annexes. */
export function EconomicsGuide({inOffer=false}:{inOffer?:boolean}) {
  const context=useMe();
  const me=context?.me,mode=context?.mode??'client';
  const role=me?.owner_id?'driver':learningRole(mode,me?.roles??[]);
  const token=getToken();
  // The server intentionally has no courier FinanceRole. Do not query another
  // workspace's financial terms, even for an account with multiple roles.
  const enabled=!!me&&!!token&&mode!=='courier';
  const scope=JSON.stringify([me?.id??null,token,mode,role]);
  const q=usePrivateRead<Guide|null>(()=>enabled
    ?get<unknown>('/api/me/economics?role='+encodeURIComponent(role)).then(value=>{
      if(!isRenderableGuide(value))throw Error('Некорректный ответ финансовых условий');
      return value;
    })
    :Promise.resolve(null),scope);
  if(!enabled)return null;
  // Discard previous account/role data synchronously, including during reload.
  if(q.error||!q.data)return <section className="card stack" aria-label="Финансовые условия">
    <b>Комиссии, баллы и рефералы</b>
    <span className="note" role={q.error?'alert':'status'}>{q.error
      ?'Не удалось загрузить актуальные условия. Не полагайтесь на старые цифры; проверьте связь или откройте оферту.'
      :'Загружаем действующие условия из системы…'}</span>
    {q.error&&<button className="btn small" type="button" disabled={q.loading}
      onClick={()=>{void q.reload();}}>Повторить загрузку</button>}
  </section>;
  const info=q.data;
  return <section className="card stack economics-guide" aria-label={'Финансовые условия: '+info.title}>
    <div>
      <span className="label">TRAKSOS · ФИНАНСОВЫЕ УСЛОВИЯ КАБИНЕТА</span>
      <h2>{info.title}</h2>
      <p className="note">
        Данные взяты из действующих настроек площадки. Примеры показывают формулу, не создавая заказ или счёт.
        {inOffer?' Это информационная сводка на текущий момент; юридически согласованная редакция документа расположена выше.':''}
      </p>
    </div>
    {info.paragraphs.map(p=><details key={p.title} className="card flat" open={true}>
      <summary><b>{p.title}</b></summary>
      <p className="note" style={{lineHeight:1.6,color:'var(--fg)'}}>{p.text}</p>
    </details>)}
    {!!info.examples.length && <div className="stack">
      <b>Математика на примерах</b>
      <div className="grid2">
        {info.examples.map(e=><div className="card flat stack" key={e.amount}>
          <span className="label">{e.title}</span>
          <p style={{lineHeight:1.55,margin:0}}>{e.formula}</p>
          <div className="between" style={{gap:8}}>
            <span className="note">Сбор / комиссия</span><b>{rub(e.fee)}</b>
          </div>
          <div className="between" style={{gap:8}}>
            <span className="note">{e.partnerReceives!=null?'Исполнитель получает':'Клиент оплачивает'}</span>
            <b>{rub(e.partnerReceives??e.total)}</b>
          </div>
        </div>)}
      </div>
    </div>}
    <p className="note">Для конкретной заявки расчёт может отличаться из-за скидок, баллов, индивидуального тарифа, акций и этапа отмены. Окончательная сумма и условия подтверждаются в самой заявке.</p>
    {(role==='master'||role==='tow') && <p className="note">Для выездной заявки сохраняется ставка комиссии на момент создания. При временной акции 0% комиссия и погашение её баллами равны нулю; при положительной ставке удержание не выше 5 000 ₽. Текущие примеры выше не пересчитывают старые заказы.</p>}
    {info.settlementStatusNote && !inOffer && <p className="note">{info.settlementStatusNote}</p>}
    {info.paymentReviewNote && !inOffer && <p className="note">{info.paymentReviewNote}</p>}
    {info.plannedVisitNote && !inOffer && <p className="note">{info.plannedVisitNote}</p>}
    {info.referralHistoryNote && !inOffer && <p className="note">{info.referralHistoryNote}</p>}
    <div className="row" style={{gap:12,flexWrap:'wrap'}}>
      <a href="#/help">Энциклопедия и вопросы</a>
      <a href="#/invite">Реферальная ссылка и мои баллы</a>
      <a href="#/support/new">Вопрос по расчёту</a>
    </div>
  </section>;
}

/** Permanent finances entry in every signed-in cabinet; no duplicated rates. */
export function EconomicsPage() {
  const context=useMe();
  if(context?.mode==='courier')return <main className="stack" style={{maxWidth:960}}>
    <Back to="help" label="К справке" />
    <h1>Финансовые условия кабинета</h1>
    <section className="card stack" aria-label="Условия для курьера">
      <b>Справка о комиссиях и баллах для курьера недоступна</b>
      <p className="note">В кабинете курьера этот раздел не применяется. Условия вашей работы уточняйте в поддержке.</p>
      <a className="btn ghost" href="#/support/new">Написать в поддержку</a>
    </section>
  </main>;
  return <main className="stack" style={{maxWidth:960}}>
    <Back to="help" label="К справке" />
    <div>
      <span className="label">TRAKSOS · УСЛОВИЯ МОЕГО КАБИНЕТА</span>
      <h1>Комиссии, баллы и рефералы</h1>
      <p className="sub">Финансовые условия вашей роли: из чего складывается итог, бонусы и реферальная программа. Цифры и примеры берутся из действующих настроек.</p>
    </div>
    <EconomicsGuide />
    <p className="note">Текущая справка не заменяет принятую оферту. Сохранение новых настроек администратором само по себе не публикует новую оферту и не означает согласие пользователя. При существенном изменении условий нужна новая редакция с датой вступления и предусмотренным уведомлением.</p>
    <div className="row" style={{gap:12,flexWrap:'wrap'}}>
      <a className="btn ghost" href="#/help">Энциклопедия ситуаций</a>
      <a className="btn ghost" href="#/support/new">Вопрос по расчётам</a>
    </div>
  </main>;
}
