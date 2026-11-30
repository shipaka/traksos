import {insurancePresentation,INSURANCE_STAGES,type InsuranceStage} from '../insurancePresentation.ts';

type Obj=Record<string,unknown>;
type Item={
  position:number;state:'unavailable'|'reconcile'|'not_created'|'created';
  vehicleId?:string;requestId?:string;label:string;detail:string;
  tone:'waiting'|'working'|'action'|'done'|'alert';canPrepare:boolean;
};
const obj=(v:unknown):v is Obj=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const statuses=new Set(['submitted','in_review','need_documents','sent_to_partner','completed','rejected','cancelled']);
const keys=(v:Obj,expected:string[])=>Object.keys(v).length===expected.length&&expected.every(k=>Object.prototype.hasOwnProperty.call(v,k));

/** Strict, presentation-only contract. No network or retry execution. Unknown
 * or inconsistent replies never enable an action. */
export function insuranceGroupProgressView(expectedGroupId:string,value:unknown){
  if(!uuid(expectedGroupId)||!obj(value)||value.groupId!==expectedGroupId||
    !Array.isArray(value.items)||!value.items.length||!Array.isArray(value.retryVehicleIds))return null;
  const items:Item[]=[],vehicles=new Set<string>(),requests=new Set<string>(),retry:string[]=[];
  let created=0,notCreated=0,unavailable=0,reconcile=0;
  for(let i=0;i<value.items.length;i++){
    const row:unknown=value.items[i],position=i+1;
    if(!obj(row)||row.position!==position)return null;
    if(row.state==='unavailable'){
      if(!keys(row,['position','state']))return null;
      unavailable++;
      items.push({position,state:'unavailable',label:'Автомобиль недоступен',
        detail:'Сведения скрыты. Проверьте состав автопарка.',tone:'alert',canPrepare:false});
      continue;
    }
    if(!uuid(row.vehicleId)||vehicles.has(row.vehicleId))return null;
    vehicles.add(row.vehicleId);
    const base={position,vehicleId:row.vehicleId};
    if(row.state==='reconcile'){
      if(!keys(row,['position','state','vehicleId']))return null;
      reconcile++;
      items.push({...base,state:'reconcile',label:'Требуется сверка заявки',
        detail:'Повторная отправка заблокирована до уточнения результата.',tone:'alert',canPrepare:false});
    }else if(row.state==='not_created'){
      if(!keys(row,['position','state','vehicleId','retryable'])||row.retryable!==true)return null;
      notCreated++;retry.push(row.vehicleId);
      items.push({...base,state:'not_created',label:'Заявка не создана',
        detail:'Проверьте анкету и отдельно подтвердите отправку.',tone:'action',canPrepare:true});
    }else if(row.state==='created'){
      if(!keys(row,['position','state','vehicleId','requestId','requestStatus','insuranceStage'])||
        !uuid(row.requestId)||requests.has(row.requestId)||
        (row.requestStatus!==null&&typeof row.requestStatus!=='string')||
        (row.insuranceStage!==null&&typeof row.insuranceStage!=='string'))return null;
      created++;requests.add(row.requestId);
      const status=row.requestStatus;
      const stage=row.insuranceStage;
      const recognized=typeof status==='string'&&statuses.has(status)&&
        (stage===null||INSURANCE_STAGES.includes(stage as InsuranceStage));
      const presentation=recognized?insurancePresentation(stage as string|null,status as string):
        {label:'Заявка зарегистрирована',detail:'Текущий статус уточняется в страховом деле.',tone:'waiting' as const};
      items.push({...base,state:'created',requestId:row.requestId,
        label:presentation.label,detail:presentation.detail,tone:presentation.tone,canPrepare:false});
    }else return null;
  }
  if(value.created!==created||value.notCreated!==notCreated||value.reconcile!==reconcile||
    value.unavailable!==unavailable||value.allRequestsCreated!==(created===items.length)||
    value.retryVehicleIds.length!==retry.length||retry.some((id,i)=>value.retryVehicleIds instanceof Array&&value.retryVehicleIds[i]!==id))return null;
  return {groupId:expectedGroupId,items,created,notCreated,unavailable,reconcile,total:items.length,
    allRequestsCreated:created===items.length};
}
