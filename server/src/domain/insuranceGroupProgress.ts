/** Pure group submission progress, not a policy or provider result.
 * Only call with a trusted, owner-scoped snapshot of canonical requests.
 * No authorization, persistence, retry execution or payment is performed here.
 */
export type InsuranceGroupOutcome =
  | {ownerId:string;vehicleId:string;state:'created';requestId:string}
  | {ownerId:string;vehicleId:string;state:'not_created';retryable:boolean}
  | {ownerId:string;vehicleId:string;state:'unknown'};
type GroupItem =
  | {vehicleId:string;state:'created';requestId:string}
  | {vehicleId:string;state:'not_created';retryable:boolean}
  | {vehicleId:string;state:'unknown'};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function invalid():never{throw new Error('invalid_insurance_group_snapshot');}
function exactKeys(value:object,keys:string[]):boolean{
  return Object.keys(value).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(value,k));
}

/** Missing or uncertain outcomes must be reconciled against storage, never
 * converted into permission to create another request. The size limit is an
 * explicit caller policy; no product limit is selected by this helper.
 */
export function insuranceGroupProgress(input:{
  ownerId:string;
  vehicleIds:readonly string[];
  outcomes:readonly InsuranceGroupOutcome[];
  maxVehicles:number;
}){
  const {ownerId,vehicleIds,outcomes,maxVehicles}=input;
  if(!uuid(ownerId)||!Number.isSafeInteger(maxVehicles)||maxVehicles<1||
    !Array.isArray(vehicleIds)||!vehicleIds.length||vehicleIds.length>maxVehicles||
    !vehicleIds.every(uuid)||new Set(vehicleIds).size!==vehicleIds.length||
    !Array.isArray(outcomes)||outcomes.length>vehicleIds.length)invalid();
  const selection=new Set(vehicleIds), byVehicle=new Map<string,GroupItem>(),requestIds=new Set<string>();
  for(const item of outcomes){
    if(!item||typeof item!=='object'||item.ownerId!==ownerId||!uuid(item.vehicleId)||
      !selection.has(item.vehicleId)||byVehicle.has(item.vehicleId))invalid();
    const base={vehicleId:item.vehicleId};
    switch(item.state){
      case 'created':
        if(!exactKeys(item,['ownerId','vehicleId','state','requestId'])||
          !uuid(item.requestId)||requestIds.has(item.requestId))invalid();
        requestIds.add(item.requestId);
        byVehicle.set(item.vehicleId,{...base,state:'created',requestId:item.requestId});
        break;
      case 'not_created':
        if(!exactKeys(item,['ownerId','vehicleId','state','retryable'])||typeof item.retryable!=='boolean')invalid();
        byVehicle.set(item.vehicleId,{...base,state:'not_created',retryable:item.retryable});
        break;
      case 'unknown':
        if(!exactKeys(item,['ownerId','vehicleId','state']))invalid();
        byVehicle.set(item.vehicleId,{...base,state:'unknown'});
        break;
      default:invalid();
    }
  }
  const items:GroupItem[]=vehicleIds.map(vehicleId=>byVehicle.get(vehicleId)??{vehicleId,state:'unknown'});
  const retryVehicleIds=items.filter(i=>i.state==='not_created'&&i.retryable).map(i=>i.vehicleId);
  const reconcileVehicleIds=items.filter(i=>i.state==='unknown').map(i=>i.vehicleId);
  const created=items.filter(i=>i.state==='created').length;
  return {items,retryVehicleIds,reconcileVehicleIds,created,
    notCreated:items.filter(i=>i.state==='not_created').length,
    unknown:reconcileVehicleIds.length,allRequestsCreated:created===items.length};
}
