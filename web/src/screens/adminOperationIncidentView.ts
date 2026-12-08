// #335: strict, bounded presentation of the registered-operation read model.
export const componentNames={
  web:'Сайт',android:'Android',backend:'Сервер',orders:'Заявки',payments:'Платежи',
  payouts:'Выплаты',refunds:'Возвраты',sms:'SMS',push:'Push',telephony:'Телефония',
  insurance:'Страхование',external_api:'Внешний API',worker:'Фоновые задачи',
} as const;
export const outcomeNames={pending:'Ожидает результата',succeeded:'Успех подтверждён',
  failed:'Отказ подтверждён',unknown:'Результат неизвестен'} as const;
export const dispositionNames={wait:'Ожидание',none:'Действий не требуется',manual_review:'Требуется проверка',
  reconcile:'Требуется финансовая сверка',schedule_retry:'Запланирован повтор'} as const;
const eventNames={started:'Операция начата',confirmed_success:'Успех подтверждён',
  confirmed_failure:'Отказ подтверждён',outcome_unknown:'Исход неизвестен',deadline_elapsed:'Истёк срок ожидания',
  reconciliation_required:'Требуется сверка',retry_scheduled:'Запланирован повтор'} as const;
const reasonNames={started:'Начало операции',confirmed_success:'Успех подтверждён',
  confirmed_failure:'Отказ подтверждён',financial_outcome_requires_verification:'Необходимо подтвердить финансовый результат',
  unconfirmed_outcome:'Исход не подтверждён',deadline_elapsed:'Истёк срок ожидания',
  unsafe_replay:'Безопасность повтора не подтверждена',non_transient_failure:'Отказ не признан временным',
  retry_limit:'Достигнут лимит повторов',verified_safe_transient_failure:'Подтверждена безопасность повтора',
  invalid_policy_input:'Некорректная политика восстановления'} as const;
export type Component=keyof typeof componentNames;
export type IncidentFilters={scope:'open'|'history';component:''|Component;correlationId:string;limit:number};
export const initialIncidentFilters:IncidentFilters={scope:'open',component:'',correlationId:'',limit:50};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fail=():never=>{throw Error('Некорректные данные журнала инцидентов');};
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:fail();
const id=(x:unknown):string=>typeof x==='string'&&uuid.test(x)?x:fail();
const bool=(x:unknown):boolean=>typeof x==='boolean'?x:fail();
const count=(x:unknown):number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0?x:fail();
const stamp=(x:unknown):string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x?x:fail();
const key=<T extends Record<string,string>>(x:unknown,labels:T):keyof T=>
  typeof x==='string'&&Object.hasOwn(labels,x)?x as keyof T:fail();
const rows=(x:unknown,limit:number):unknown[]=>Array.isArray(x)&&x.length<=limit?x:fail();
const openDispositions=new Set<string>(['manual_review','reconcile','schedule_retry']);
function operation(raw:unknown){
  const x=obj(raw);
  if(x.operationKind!=='financial'&&x.operationKind!=='other')return fail();
  const component=key(x.component,componentNames),outcome=key(x.outcome,outcomeNames),disposition=key(x.disposition,dispositionNames);
  if((['payments','payouts','refunds'].includes(component)&&x.operationKind!=='financial')||
    (x.operationKind==='financial'&&disposition==='schedule_retry'))return fail();
  const startedAt=stamp(x.startedAt),deadlineAt=stamp(x.deadlineAt),updatedAt=stamp(x.updatedAt);
  if(deadlineAt<startedAt||updatedAt<startedAt)return fail();
  return {correlationId:id(x.correlationId),component,operationKind:x.operationKind,outcome,disposition,
    startedAt,deadlineAt,updatedAt,retriesCompleted:count(x.retriesCompleted),
    retryNotBefore:x.retryNotBefore===null?null:stamp(x.retryNotBefore)};
}
export type IncidentOperation=ReturnType<typeof operation>;
export function incidentQuery(f:IncidentFilters){
  if(!['open','history'].includes(f.scope)||!Number.isInteger(f.limit)||f.limit<1||f.limit>200||
    (f.component!==''&&!Object.hasOwn(componentNames,f.component)))throw Error('Проверьте фильтры');
  const q=new URLSearchParams({scope:f.scope,limit:String(f.limit)});
  if(f.component)q.set('component',f.component);
  const correlation=f.correlationId.trim().toLowerCase();
  if(correlation){if(!uuid.test(correlation))throw Error('Введите полный UUID операции');q.set('correlationId',correlation);}
  return q.toString();
}
const monitorNames={short_batch:'Пакет обработан (не подтверждает отсутствие очереди)',
  batch_budget:'Достигнут предел пакетов',failed:'Проверка завершилась ошибкой'} as const;
function parseMonitor(raw:unknown){
  if(raw===undefined)return {state:'unknown' as const,inFlight:false,last:null};
  const x=obj(raw),inFlight=bool(x.inFlight);
  if(x.state==='not_configured'){
    if(inFlight||x.last!==null)return fail();
    return {state:'not_configured' as const,inFlight:false,last:null};
  }
  if(x.state!=='sandbox_pilot')return fail();
  if(x.last===null)return {state:'sandbox_pilot' as const,inFlight,last:null};
  const last=obj(x.last),state=key(last.state,monitorNames),processed=count(last.processed),completedBatches=count(last.completedBatches);
  if(completedBatches>3||processed>completedBatches*100||
    (state==='batch_budget'&&(completedBatches!==3||processed!==300))||
    (state==='short_batch'&&(completedBatches===0||processed>=completedBatches*100)))return fail();
  const observedAtMs=last.observedAtMs===null?null:count(last.observedAtMs);
  if((observedAtMs===null&&(state!=='failed'||processed!==0||completedBatches!==0))||
    (observedAtMs!==null&&observedAtMs>253402300799999))return fail();
  return {state:'sandbox_pilot' as const,inFlight,last:{label:monitorNames[state],processed,completedBatches,observedAtMs}};
}
export function parseIncidentList(raw:unknown,f:IncidentFilters){
  const x=obj(raw);const correlation=f.correlationId.trim().toLowerCase();
  if(x.scope!==f.scope||x.coverage!=='registered_operations_only')return fail();
  const items=rows(x.items,f.limit).map(operation),seen=new Set<string>();
  for(const item of items){
    if(seen.has(item.correlationId)||(f.component&&item.component!==f.component)||
      (correlation&&item.correlationId!==correlation)||(f.scope==='open'&&!openDispositions.has(item.disposition)))return fail();
    seen.add(item.correlationId);
  }
  const truncated=bool(x.truncated);
  // Older compatible server versions do not provide a total; never infer it.
  const matchingCount=x.matchingCount===undefined?null:count(x.matchingCount);
  if(truncated&&items.length!==f.limit)return fail();
  if(matchingCount!==null&&(items.length!==Math.min(matchingCount,f.limit)||
    truncated!==(matchingCount>f.limit)))return fail();
  return {items,truncated,matchingCount,monitor:parseMonitor(x.monitor)};
}
export function parseIncidentDetail(raw:unknown,expectedId:string,limit=100){
  const x=obj(raw),op=operation(x.operation),seen=new Set<string>();
  if(op.correlationId!==expectedId)return fail();
  const events=rows(x.events,limit).map(raw=>{
    const e=obj(raw),eventId=id(e.eventId);
    if(seen.has(eventId))return fail();seen.add(eventId);
    return {eventId,occurredAt:stamp(e.occurredAt),kind:eventNames[key(e.kind,eventNames)],
      // Future reason codes must never expose arbitrary provider error text.
      reason:typeof e.reason==='string'&&Object.hasOwn(reasonNames,e.reason)?
        reasonNames[e.reason as keyof typeof reasonNames]:'Причина не классифицирована'};
  });
  return {operation:op,events,truncated:bool(x.truncated)};
}
