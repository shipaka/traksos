import {isDeepStrictEqual} from 'node:util';
import type {Db} from '../db/index.ts';
import type {AuthUser} from '../http/router.ts';
import {bad,conflict,forbidden,notFound} from '../http/router.ts';
import {lockInsuranceGroupSelection} from './insuranceGroupSelection.ts';
import {VehicleServiceRequests,type ManualInsuranceInput} from './vehicleServiceRequests.ts';

type ConfirmedItemInput={
  agentId:string;
  consentToPartner:true;
  details:Omit<ManualInsuranceInput['details'],'consentAt'>;
  comment?:string;
};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

/** Internal PG service. Input must be validated by the future trusted adapter
 * using the existing manual insurance schema. No external calls or notifications
 * inside the transaction. One explicit user-confirmed item per invocation.
 */
export async function createInsuranceGroupItem(db:Db,user:AuthUser,groupId:string,vehicleId:string,input:ConfirmedItemInput){
  if(db.driver!=='pg')throw forbidden('Групповое страхование недоступно');
  if(!uuid(groupId)||!uuid(vehicleId)||!uuid(input?.agentId)||input?.consentToPartner!==true)
    throw bad('invalid_group_item','Проверьте данные и согласие на передачу');
  return db.tx(async q=>{
    // Lock only this vehicle: deletion of another draft vehicle does not
    // prevent independent progress for a still-owned vehicle.
    await lockInsuranceGroupSelection(q,user,[vehicleId],1);
    const group=await q.one<{id:string}>(
      'select id from insurance_group_drafts where id=$1 and owner_id=$2 and $3::uuid=any(vehicle_ids)',
      [groupId,user.id,vehicleId]);
    if(!group)throw notFound('Групповая заявка или автомобиль недоступны');
    const linked=await q.one<{request_id:string}>(
      'select request_id from insurance_group_items where group_id=$1 and vehicle_id=$2',[groupId,vehicleId]);
    // Normalize optional fields as PostgreSQL JSONB does; never copy applicant
    // details into a second table. Consent timestamp remains server generated.
    const details=JSON.parse(JSON.stringify({applicant:input.details.applicant,vehicle:input.details.vehicle}));
    if(linked){
      const existing=await q.one<{id:string;assigned_to:string|null;comment:string|null;insurance_details:ManualInsuranceInput['details']|null}>(
        'select id,assigned_to,comment,insurance_details from vehicle_service_requests where id=$1 and owner_id=$2 and vehicle_id=$3 and kind=$4 for update',
        [linked.request_id,user.id,vehicleId,'insurance']);
      if(!existing||!existing.insurance_details)throw conflict('group_item_reconcile','Требуется сверка существующей заявки');
      const {consentAt,...original}=existing.insurance_details;
      if(!consentAt||existing.assigned_to!==input.agentId||existing.comment!==(input.comment??null)||!isDeepStrictEqual(original,details))
        throw conflict('group_item_conflict','Заявка уже существует; изменённые данные не отправлены');
      return {requestId:existing.id,replayed:true};
    }
    const request=await new VehicleServiceRequests(db).createInTransaction(q,user,vehicleId,'insurance',input.comment,{
      agentId:input.agentId,details:{...details,consentAt:new Date().toISOString()},
    });
    await q.query('insert into insurance_group_items(group_id,vehicle_id,request_id) values($1,$2,$3)',
      [groupId,vehicleId,request.id]);
    return {requestId:request.id as string,replayed:false};
  });
}
