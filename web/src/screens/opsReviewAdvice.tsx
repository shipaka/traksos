import {useState} from 'react';
import {SERVICES} from '../dict.ts';
const actions={
  partner_review:['not_connected','Проверить подключение партнёров'],
  shift_review:['temporarily_unavailable','Проверить график и доступность смены'],
  response_review:['no_response','Проверить доставку вызовов и скорость ответа'],
  offer_review:['offers_withdrawn','Разобрать отозванные предложения'],
  evidence_review:['unknown','Уточнить причину отсутствия исполнителя'],
} as const;
type Kind=keyof typeof actions;
type Group={service:string;zone:string;night:boolean;total:number;absence:Record<string,number>};
type Item={service:string;zone:string;night:boolean;kind:Kind;cases:number;orders:number;shareBps:number};
type Advice={status:'disabled'|'unavailable'}|{status:'review_only';policy:{version:string;minOrders:number;minCases:number;minShareBps:number};
  items:Item[];unknownScopeOrders:number;smallSampleGroups:number};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const n=(x:unknown,min=0):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=10000;
const id=(g:{service:string;zone:string;night:boolean})=>JSON.stringify([g.service,g.zone,g.night]);
export function decodeOpsAdvice(raw:unknown,groups:Group[]):Advice{
  if(!obj(raw)||raw.regionalShortageConfirmed!==false||raw.headcount!==null||raw.automaticCommission!==false||
    raw.automaticRecruitment!==false||raw.commissionScopeSupported!==false||!Array.isArray(raw.items))throw Error('Invalid review advice');
  if(raw.status==='disabled'||raw.status==='unavailable'){
    if(raw.items.length!==0)throw Error('Invalid inactive advice');
    return {status:raw.status};
  }
  const p=raw.policy;
  if(raw.status!=='review_only'||raw.coverage!=='retained_current_failure_reasons'||!obj(p)||
    typeof p.version!=='string'||!/^[a-zA-Z0-9_-]{1,60}$/.test(p.version)||
    !n(p.minOrders,1)||!n(p.minCases,1)||!n(p.minShareBps,1)||!n(raw.unknownScopeOrders)||!n(raw.smallSampleGroups)||
    raw.items.length>groups.length*5)throw Error('Invalid advice coverage');
  const policy={version:p.version,minOrders:p.minOrders,minCases:p.minCases,minShareBps:p.minShareBps};
  const byGroup=new Map(groups.map(g=>[id(g),g])),seen=new Set<string>();
  const items:Item[]=raw.items.map((x:unknown)=>{
    if(!obj(x)||typeof x.service!=='string'||typeof x.zone!=='string'||typeof x.night!=='boolean'||typeof x.kind!=='string'||
      !Object.hasOwn(actions,x.kind)||!n(x.cases,1)||!n(x.orders,1)||!n(x.shareBps)||x.commissionReview!=='not_evaluated')
      throw Error('Invalid advice row');
    const g=byGroup.get(id({service:x.service,zone:x.zone,night:x.night})),kind=x.kind as Kind,k=id({service:x.service,zone:x.zone,night:x.night})+':'+kind;
    if(!g||g.zone==='unknown'||g.service==='unknown'||seen.has(k)||x.orders!==g.total||
      x.cases!==g.absence[actions[kind][0]]||x.orders<policy.minOrders||x.cases<policy.minCases||
      x.cases*10000<x.orders*policy.minShareBps||x.shareBps!==Math.floor(x.cases*10000/x.orders))throw Error('Advice not supported by cohort');
    seen.add(k);
    return {service:x.service,zone:x.zone,night:x.night,kind,cases:x.cases,orders:x.orders,shareBps:x.shareBps};
  });
  return {status:'review_only',policy,items,unknownScopeOrders:raw.unknownScopeOrders,smallSampleGroups:raw.smallSampleGroups};
}
export function OpsReviewAdvice({raw,groups}:{raw:unknown;groups:Group[]}){
  const [page,setPage]=useState(0);
  let advice:Advice;
  try{advice=decodeOpsAdvice(raw,groups);}catch{return <div className="note">Рекомендации недоступны: не удалось подтвердить соответствие отчёту.</div>;}
  if(advice.status!=='review_only')return <div className="note">Рекомендации отключены или недоступны: требуется утверждённая политика анализа и корректный отчёт.</div>;
  const size=10,p=advice.policy;
  return <section className="card stack">
    <b>Что проверить руководителю</b>
    <div className="note">Порог {p.version}: от {p.minOrders} заявок, {p.minCases} случаев, {p.minShareBps/100}% заявок группы. Это основания для проверки, не доказанный дефицит.</div>
    {!advice.items.length&&<div className="note">Порог не достигнут. Достаточность исполнителей не оценена.</div>}
    {advice.items.slice(page*size,(page+1)*size).map(i=><div className="stack" key={id(i)+':'+i.kind}>
      <b>{SERVICES[i.service]?.name??i.service} · {i.zone} · {i.night?'Ночь':'День'}</b>
      <div>{actions[i.kind][1]}</div>
      <div className="note">{i.cases} из {i.orders} заявок ({i.shareBps/100}%).</div>
    </div>)}
    {advice.items.length>size&&<div className="sum"><button className="btn ghost" type="button" disabled={page===0} onClick={()=>setPage(v=>v-1)}>Назад</button>
      <span>{page+1} / {Math.ceil(advice.items.length/size)}</span><button className="btn ghost" type="button" disabled={(page+1)*size>=advice.items.length} onClick={()=>setPage(v=>v+1)}>Далее</button></div>}
    <div className="note">Неизвестная область: {advice.unknownScopeOrders} заявок. Малые выборки: {advice.smallSampleGroups} групп.</div>
    <details><summary>Подготовка временной комиссии</summary>
      <p className="note">До решения проверьте историю реальных заявок, доступность подходящих исполнителей в этой смене, экономику заказа, бюджет и условия акции. Определите период сравнения и критерий прекращения.</p>
      <p className="note">Действующие акции ограничены услугой, а не зоной или сменой. Не запускайте общую акцию вместо локальной без согласования. Ставка и число новых специалистов не рассчитаны; ничего не изменено.</p>
    </details>
  </section>;
}
