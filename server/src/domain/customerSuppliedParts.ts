/** P11-01: isolated advisory contract, not an authorization or order writer. */
export type PartBinding = Readonly<{ orderId:string; clientId:string; vehicleId:string|null }>;
export type CustomerPart = Readonly<{ id:string; name:string; article:string|null; quantity:number;
  condition:'new'|'used'|'damaged'|'unknown'; photoIds:readonly string[] }>;
export type PartDecision = 'compatible'|'incompatible'|'inspection_required';
export type Assignment = Readonly<{ performerId:string; epoch:string }>;
export type PartReview = Readonly<{ partId:string; decision:PartDecision; note:string|null; atMs:number }>;
export type CustomerPartsSnapshot = Readonly<{
  binding:PartBinding; revision:number; listRevision:number; changedAtMs:number;
  items:readonly CustomerPart[]; assignment:Assignment|null; reviews:readonly PartReview[];
}>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function fail(code:string):never { throw new Error(code); }
function id(v:unknown):string { if(typeof v!=='string'||!uuid.test(v))fail('invalid_id'); return v; }
function record(v:unknown,keys:readonly string[]):Record<string,unknown> {
  if(v===null||typeof v!=='object'||Array.isArray(v))fail('invalid_fields');
  const obj=v as Record<string,unknown>;
  if(Object.keys(obj).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(obj,k)))fail('invalid_fields');
  return obj;
}
function bounded(v:unknown,max:number):string {
  if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/.test(v)||!v.trim())fail('invalid_text');
  return v.trim();
}
function optional(v:unknown,max:number):string|null { return v===null?null:bounded(v,max); }
function validBinding(v:PartBinding):PartBinding {
  return {orderId:id(v.orderId),clientId:id(v.clientId),vehicleId:v.vehicleId===null?null:id(v.vehicleId)};
}
function sameBinding(a:PartBinding,b:PartBinding):boolean {
  return a.orderId===b.orderId&&a.clientId===b.clientId&&a.vehicleId===b.vehicleId;
}
function validAssignment(a:Assignment):Assignment {
  return {performerId:id(a.performerId),epoch:id(a.epoch)};
}
function sameAssignment(a:Assignment|null,b:Assignment|null):boolean {
  return a!==null&&b!==null&&a.performerId===b.performerId&&a.epoch===b.epoch;
}
function nextRevision(binding:PartBinding,previous:CustomerPartsSnapshot|null,expected:number,atMs:number):number {
  if(previous&&!sameBinding(binding,previous.binding))fail('binding_conflict');
  if(!Number.isSafeInteger(expected)||expected<0||expected!==(previous?.revision??0)||expected>=Number.MAX_SAFE_INTEGER)fail('revision_conflict');
  if(!Number.isSafeInteger(atMs)||atMs<0||(previous&&atMs<previous.changedAtMs))fail('invalid_clock');
  return expected+1;
}
export function normalizeCustomerParts(input:unknown):CustomerPart[] {
  if(!Array.isArray(input)||input.length>50)fail('invalid_list');
  const seen=new Set<string>();
  const result:CustomerPart[]=[];
  for(const raw of input){
    const row=record(raw,['id','name','article','quantity','condition','photoIds']);
    const partId=id(row.id);
    if(seen.has(partId))fail('duplicate_part');
    seen.add(partId);
    if(typeof row.quantity!=='number'||!Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>10000)fail('invalid_quantity');
    const condition=row.condition;
    if(condition!=='new'&&condition!=='used'&&condition!=='damaged'&&condition!=='unknown')fail('invalid_condition');
    if(!Array.isArray(row.photoIds)||row.photoIds.length>5)fail('invalid_photos');
    const photoIds=row.photoIds.map(id);
    if(new Set(photoIds).size!==photoIds.length)fail('duplicate_photo');
    result.push({id:partId,name:bounded(row.name,200),article:optional(row.article,100),quantity:row.quantity,condition,photoIds});
  }
  return result;
}
/** Call only after live customer/driver authority and order editability checks. */
export function replaceCustomerParts(binding:PartBinding,previous:CustomerPartsSnapshot|null,expected:number,input:unknown,atMs:number):CustomerPartsSnapshot {
  const scope=validBinding(binding);
  const revision=nextRevision(scope,previous,expected,atMs);
  return {binding:scope,revision,listRevision:revision,changedAtMs:atMs,items:normalizeCustomerParts(input),assignment:null,reviews:[]};
}
/** Caller MUST derive current assignment and actor from the live order/session in one transaction. */
export function reviewCustomerPart(binding:PartBinding,previous:CustomerPartsSnapshot,expected:number,assignment:Assignment,actorId:string,input:unknown,atMs:number):CustomerPartsSnapshot {
  const scope=validBinding(binding);
  const revision=nextRevision(scope,previous,expected,atMs);
  const current=validAssignment(assignment);
  if(id(actorId)!==current.performerId)fail('performer_mismatch');
  const raw=record(input,['partId','decision','note']);
  const partId=id(raw.partId);
  if(!previous.items.some(p=>p.id===partId))fail('unknown_part');
  const decision=raw.decision;
  if(decision!=='compatible'&&decision!=='incompatible'&&decision!=='inspection_required')fail('invalid_decision');
  const review:PartReview={partId,decision,note:optional(raw.note,500),atMs};
  const existing=sameAssignment(previous.assignment,current)?previous.reviews:[];
  return {binding:scope,revision,listRevision:previous.listRevision,changedAtMs:atMs,
    items:previous.items,assignment:current,reviews:[...existing.filter(r=>r.partId!==partId),review]};
}
/** No current review survives reassignment, even when the same performer returns with a new epoch. */
export function currentCustomerPartReviews(binding:PartBinding,snapshot:CustomerPartsSnapshot,current:Assignment|null):readonly PartReview[] {
  if(!sameBinding(validBinding(binding),snapshot.binding))fail('binding_conflict');
  if(current===null||!sameAssignment(snapshot.assignment,validAssignment(current)))return [];
  return snapshot.reviews.map(r=>({...r}));
}
