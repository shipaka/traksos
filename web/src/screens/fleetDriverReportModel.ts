import {localDateTime,uncertainWrite} from './fleetDefectSheetModel.ts';
export {localDateTime,uncertainWrite};
export type ReportRole='driver'|'mechanic'|'owner';
export type ReportStatus='submitted'|'reviewing'|'awaiting_owner'|'closed';
export type Urgency='routine'|'attention'|'urgent';
export type ReportFilter='all'|ReportStatus;
export type Report={id:string;revision:number;component:string;symptoms:string;
  observedAt:string;odometerKm:number|null;reportedUrgency:Urgency;status:ReportStatus;
  changedAt:string;recommendation:string|null};
export type Capabilities={role:ReportRole;canSubmit:boolean;canReview:boolean;canDecide:boolean;canReadHistory:boolean};
export type ReportPage={items:Report[];nextAfter:string|null;capabilities:Capabilities};
export type ReportHistoryItem={id:string;revision:number;status:ReportStatus;changedAt:string;
  event:string;eventNote:string|null;recommendation:string|null;changedBy:string};
export type ReportHistory={latestRevision:number;items:ReportHistoryItem[];nextBefore:number|null};
export type SubmitForm={component:string;symptoms:string;observedLocal:string;odometer:string;urgency:Urgency};
export type ActionKind='acknowledge'|'recommend'|'resolve'|'return_for_review';
export type Command={kind:'submit';component:string;symptoms:string;observedAt:string;odometerKm:number|null;urgency:Urgency}|
  {kind:'acknowledge'}|{kind:'recommend'|'resolve'|'return_for_review';note:string};
export type Pending=Readonly<{body:string}>;
export const statusLabels:Record<ReportStatus,string>={submitted:'Отправлено',reviewing:'На рассмотрении механика',
  awaiting_owner:'Ожидает решения владельца',closed:'Рассмотрено'};
export const urgencyLabels:Record<Urgency,string>={routine:'Обычное',attention:'Требует внимания',urgent:'Срочное по оценке водителя'};
export const actionLabels:Record<ActionKind,string>={acknowledge:'Принять на рассмотрение',recommend:'Передать рекомендации',
  resolve:'Закрыть рассмотрение',return_for_review:'Вернуть на уточнение'};
export function actionsFor(item:Report,c:Capabilities):ActionKind[]{
  if(c.role==='mechanic'&&c.canReview===true){
    if(item.status==='submitted')return ['acknowledge'];
    if(item.status==='reviewing')return ['recommend'];
  }
  if(c.role==='owner'&&c.canDecide===true&&item.status==='awaiting_owner')return ['resolve','return_for_review'];
  return [];
}
function required(value:string,max:number){
  const v=value.trim();
  if(!v||v.length>max)throw Error('Заполните обязательные поля');
  return v;
}
export function submitCommand(form:SubmitForm,now=Date.now()):Command{
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(form.observedLocal))throw Error('Укажите дату наблюдения');
  const d=new Date(form.observedLocal);
  if(!Number.isFinite(d.getTime())||localDateTime(d.toISOString())!==form.observedLocal||d.getTime()>now)
    throw Error('Проверьте дату наблюдения');
  const raw=form.odometer.trim(),km=raw===''?null:Number(raw);
  if(km!==null&&(!/^\d+$/.test(raw)||!Number.isInteger(km)||km<0||km>100000000))throw Error('Проверьте пробег');
  return {kind:'submit',component:required(form.component,160),symptoms:required(form.symptoms,2000),
    observedAt:d.toISOString(),odometerKm:km,urgency:form.urgency};
}
export function actionCommand(kind:ActionKind,note:string):Command{
  return kind==='acknowledge'?{kind}:{kind,note:required(note,2000)};
}
export function makeReportRequest(requestId:string,item:Report|null,command:Command):Pending{
  return Object.freeze({body:JSON.stringify({requestId,reportId:item?.id??null,
    expectedRevision:item?.revision??0,command})});
}
