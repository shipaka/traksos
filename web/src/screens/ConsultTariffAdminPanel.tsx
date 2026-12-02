import {useEffect,useRef,useState} from 'react';
import {getToken,rub} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeTariffReview,decisionKey,grantKey,recordedDecision,type AdminTariffGrant,type TariffDecision,type TariffReview,type TariffReviewKey} from './consultTariffAdminView.ts';

type Props={enabled?:boolean;grant:AdminTariffGrant|null;currentGrant:()=>AdminTariffGrant|null;
  /** Parent must enforce canonical admin review/decision transport and fresh
   * confirmation capability; never a direct generic settings update. */
  read:()=>Promise<unknown>;decide:(review:TariffReviewKey,decision:TariffDecision,confirmed:true)=>Promise<unknown>};
const foreground=()=>document.visibilityState==='visible'&&navigator.onLine;
const labels={unapproved:'Нет записанного утверждения',recorded:'Утверждение текущей редакции записано',stale:'Предыдущая редакция устарела',revoked:'Утверждение отозвано'};
export function ConsultTariffAdminPanel(props:Props){
  const {me}=useMe();
  const latest=useRef({props,me});latest.current={props,me};
  const alive=useRef(false),serial=useRef(0),running=useRef(false);
  const [snapshot,setSnapshot]=useState<{scope:string;value:TariffReview}|null>(null);
  const [checked,setChecked]=useState<string|null>(null),[decision,setDecision]=useState<TariffDecision>('approve');
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  function grant():AdminTariffGrant|null{
    const {props:p,me:m}=latest.current;
    const g=p.grant,key=grantKey(g);
    return p.enabled===true&&g&&key&&m&&m.id===g.actorId&&m.roles.length===1&&m.roles[0]==='admin'&&
      key===grantKey(p.currentGrant())&&foreground()&&!!getToken()?g:null;
  }
  function invalidate(){serial.current++;setSnapshot(null);setChecked(null);setNotice('');}
  const scope=grantKey(grant()),token=getToken();
  useEffect(()=>{
    alive.current=true;
    const reset=()=>invalidate(),visibility=()=>{if(!foreground())reset();};
    document.addEventListener('visibilitychange',visibility);
    for(const e of ['offline','pagehide','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,reset);
    return ()=>{alive.current=false;serial.current++;document.removeEventListener('visibilitychange',visibility);
      for(const e of ['offline','pagehide','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,reset);};
  },[]);
  useEffect(()=>invalidate(),[scope,token,props.read,props.decide]);
  const review=snapshot?.scope===scope?snapshot.value:null,key=decisionKey(grant(),review,decision);
  async function act(mode:'read'|'decide'){
    const g=grant(),s=grantKey(g),t=getToken(),p=latest.current.props;
    if(!s||!t||running.current)return;
    const r=snapshot?.scope===s?snapshot.value:null,k=decisionKey(g,r,decision);
    if(mode==='decide'&&(!r||!k||checked!==k))return;
    running.current=true;const ticket=++serial.current;
    const live=()=>alive.current&&serial.current===ticket&&getToken()===t&&grantKey(grant())===s&&
      latest.current.props.read===p.read&&latest.current.props.decide===p.decide;
    setBusy(true);setChecked(null);setSnapshot(null);setNotice('');
    try{
      if(mode==='read'){
        const v=decodeTariffReview(await p.read());if(!live())return;
        if(v)setSnapshot({scope:s,value:v});else setNotice('Редакция недоступна. Обновите данные.');
      }else if(r){
        const result=await p.decide(r.review,decision,true);if(!live())return;
        setNotice(recordedDecision(result,r,decision)?'Решение записано. Загрузите текущую редакцию для проверки.':'Результат не подтверждён. Сначала загрузите текущую редакцию.');
      }
    }catch{if(live())setNotice('Результат не подтверждён. Сначала загрузите текущую редакцию.');}
    finally{running.current=false;if(alive.current)setBusy(false);}
  }
  if(!scope)return null;
  return <section className="card stack">
    <h3>Тарифы телефонных консультаций</h3>
    <button type="button" className="btn ghost" disabled={busy} onClick={()=>void act('read')}>Загрузить текущую редакцию</button>
    {notice&&<div className="banner" role="status">{notice}</div>}
    {review&&<div className="stack">
      <b>{labels[review.status]}</b>
      <span className="note">Редакция настроек №{review.review.settingsAuditId}. Последнее решение: {review.review.lastDecisionId??'нет'}.</span>
      {review.prices.map(p=><div key={p.specialty} className="between"><span>{p.specialty}</span><b>{rub(p.total)}</b></div>)}
      {!review.prices.length&&<p className="note">Нет корректного списка цен по специализациям.</p>}
      <span className="note">Запись утверждения не подтверждает запуск услуги или доступность оплаты. Изменение цен выполняется отдельно в настройках.</span>
      {(review.canApprove||review.canRevoke)&&<>
        <label className="stack">Решение<select className="field" disabled={busy} value={decision} onChange={e=>{setDecision(e.target.value as TariffDecision);setChecked(null);}}>
          <option value="approve" disabled={!review.canApprove}>Утвердить текущую редакцию</option>
          <option value="revoke" disabled={!review.canRevoke}>Отозвать утверждение</option>
        </select></label>
        <label><input type="checkbox" disabled={busy||!key} checked={!!key&&checked===key} onChange={e=>setChecked(e.target.checked?key:null)}/> Я проверил редакцию и подтверждаю выбранное решение.</label>
        <button type="button" className="btn" disabled={busy||!key||checked!==key} onClick={()=>void act('decide')}>Записать решение</button>
      </>}
    </div>}
  </section>;
}
