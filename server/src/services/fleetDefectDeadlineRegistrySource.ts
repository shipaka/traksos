import type {Queryable} from '../db/index.ts';
import {conflict,forbidden} from '../http/router.ts';
import type {DefectDeadlineInput} from '../domain/fleetDefectDeadlineCalendar.ts';
import {projectFleetDefect} from '../domain/fleetDefectLifecycle.ts';
import {decodeFleetDefectEvents,type DefectStoredEvent} from './fleetDefectStore.ts';
import {readDefectDeadlineCohort} from './fleetDefectDeadlineAuthority.ts';
import type {DeadlineCanonicalFactory} from './fleetDefectDeadlineCanonicalSource.ts';

type Key={organization_id:string;vehicle_id:string;defect_id:string};
type EventRow=Key&DefectStoredEvent;
type Label={vehicleId:string;label:string};
const MAX_DEFECTS=20000,MAX_EVENTS=100000;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const streamKey=(r:Key)=>JSON.stringify([r.vehicle_id,r.defect_id]);
const invalid=():never=>{throw conflict('invalid_deadline_registry_snapshot');};
type DefectSection=DefectDeadlineInput['defects'];

// Same canonical relations, decoder and lifecycle as #342, no separate
// deadline data store. Extract this shared bounded reader into #342 when
// the aggregate workspace and this pilot are integrated.
export async function readDeadlineRegistry(q:Queryable,organizationId:string,vehicleIds:readonly string[],now:number):Promise<DefectSection>{
  if(!uuid(organizationId)||!Number.isSafeInteger(now)||now<0||now>8640000000000000||
    vehicleIds.length>5000||vehicleIds.some(v=>!uuid(v))||new Set(vehicleIds).size!==vehicleIds.length)invalid();
  if(!vehicleIds.length)return {complete:true,items:[]};
  const ids=new Set(vehicleIds);
  const keys=await q.query<Key>(`select organization_id,vehicle_id,defect_id from fleet_defects
    where organization_id=$1 and vehicle_id=any($2::uuid[]) order by vehicle_id,defect_id limit $3`,
    [organizationId,[...vehicleIds],MAX_DEFECTS+1]);
  if(keys.length>MAX_DEFECTS)return null;
  const streams=new Map<string,DefectStoredEvent[]>();
  const validKey=(k:Key)=>k.organization_id===organizationId&&ids.has(k.vehicle_id)&&uuid(k.defect_id);
  for(const k of keys){
    if(!validKey(k)||streams.has(streamKey(k)))invalid();
    streams.set(streamKey(k),[]);
  }
  const events=await q.query<EventRow>(`select organization_id,vehicle_id,defect_id,sequence,event_id,actor_id,at_ms,payload
    from fleet_defect_events where organization_id=$1 and vehicle_id=any($2::uuid[])
    order by vehicle_id,defect_id,sequence limit $3`,[organizationId,[...vehicleIds],MAX_EVENTS+1]);
  if(events.length>MAX_EVENTS)return null;
  for(const row of events){
    const stream=streams.get(streamKey(row));
    if(!validKey(row)||!stream||stream.length>=1000)invalid();
    stream.push(row);
  }
  try{
    return {complete:true,items:keys.map(k=>{
      const d=projectFleetDefect({ownerId:organizationId,vehicleId:k.vehicle_id,defectId:k.defect_id},
        decodeFleetDefectEvents(streams.get(streamKey(k))!),now);
      // Do not hand raw event history, actor/evidence/repair references to
      // the calendar transport. Project only the exact domain fields.
      return {ownerId:d.ownerId,vehicleId:d.vehicleId,defectId:d.defectId,description:d.description,
        priority:d.priority,status:d.status,dueMs:d.dueMs,responsibleId:d.responsibleId,
        reportedAtMs:d.reportedAtMs,lastEventAtMs:d.lastEventAtMs,overdue:d.overdue,roadworthiness:d.roadworthiness};
    })};
  }catch{return invalid();}
}

// Explicit factory for createApp({fleetDefectDeadlinePilot:{schemaReady:true,
// canonicalFactory:deadlineRegistryFactory,grants:approvedProvider},...}).
// Caller still supplies independent generation-bound grant provider; this
// factory does not create permissions or mount routes itself.
export const deadlineRegistryFactory:DeadlineCanonicalFactory=grants=>({async read(q,actor,request,now){
  if(request.period!==null)throw forbidden();
  const scope={organizationId:request.organizationId,audience:request.audience};
  const cohort=await readDefectDeadlineCohort(q,actor,scope);
  const ids=cohort.vehicles.map(v=>v.vehicleId);
  if(await grants.defectRegistry(q,actor,request,ids)!==true)throw forbidden();
  const labels=ids.length?await q.query<Label>(`select id as "vehicleId",concat_ws(' ',brand,model,year::text) as label
    from vehicles where owner_id=$1 and id=any($2::uuid[]) order by id limit $3`,
    [cohort.ownerId,ids,ids.length+1]):[];
  if(labels.length!==ids.length||new Set(labels.map(v=>v.vehicleId)).size!==ids.length||
    labels.some(v=>!ids.includes(v.vehicleId)||typeof v.label!=='string'||!v.label.trim()||v.label.length>200))invalid();
  const defects=await readDeadlineRegistry(q,scope.organizationId,ids,now);
  return {authorizedAudience:scope.audience,snapshot:{...scope,asOfMs:now,vehicles:{complete:true,
    items:labels.map(v=>({vehicleId:v.vehicleId,label:v.label}))},defects}};
}});
