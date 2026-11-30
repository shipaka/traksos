import {randomUUID} from 'node:crypto';
import type {Db} from '../db/index.ts';
import type {AuthUser} from '../http/router.ts';
import {bad,conflict,forbidden} from '../http/router.ts';
import {lockInsuranceGroupSelection} from './insuranceGroupSelection.ts';

type DraftRow={id:string;vehicle_ids:string[];created_at:Date|string};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const view=(row:DraftRow,replayed:boolean)=>({
  id:row.id,vehicleIds:row.vehicle_ids,createdAt:row.created_at,replayed,
  state:'draft' as const,
});

/** Internal only. No request, quote, payment or insurer call is made.
 * Explicit server-side group size policy required. No runtime activation.
 */
export async function createInsuranceGroupDraft(
  db:Db,user:AuthUser,retryKey:string,vehicleIds:readonly string[],maxVehicles:number,
){
  if(db.driver!=='pg')throw forbidden('Групповое страхование недоступно');
  if(!uuid(retryKey))throw bad('invalid_group_key','Некорректный ключ отправки');
  return db.tx(async q=>{
    // Recheck current owner and every vehicle even for exact replay.
    // Existing lock on owner serializes all group creation for that owner.
    const selection=await lockInsuranceGroupSelection(q,user,vehicleIds,maxVehicles);
    const existing=await q.one<DraftRow>(
      'select id,vehicle_ids,created_at from insurance_group_drafts where owner_id=$1 and retry_key=$2',
      [selection.ownerId,retryKey]);
    if(existing){
      if(!same(existing.vehicle_ids,selection.vehicleIds))
        throw conflict('group_key_conflict','Этот ключ уже использован для другого списка автомобилей');
      return view(existing,true);
    }
    const created=await q.one<DraftRow>(
      `insert into insurance_group_drafts(id,owner_id,retry_key,vehicle_ids)
       values($1,$2,$3,$4::uuid[]) returning id,vehicle_ids,created_at`,
      [randomUUID(),selection.ownerId,retryKey,[...selection.vehicleIds]]);
    if(!created)throw new Error('insurance_group_draft_insert_failed');
    return view(created,false);
  });
}
