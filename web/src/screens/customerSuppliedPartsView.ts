export type PartCondition='new'|'used'|'damaged'|'unknown';
export type PartDecision='compatible'|'incompatible'|'inspection_required';
export type PartRow={id:string;name:string;article:string|null;quantity:number;condition:PartCondition;photoIds:string[]};
export type PartReview={partId:string;decision:PartDecision;note:string|null;atMs:number};
export type PartsView={scopeEpoch:string;assignmentEpoch:string|null;revision:number;listRevision:number;items:PartRow[];
  reviews:PartReview[];canReplace:boolean;canReview:boolean};
export const conditions:Record<PartCondition,string>={new:'Новая',used:'Б/у',damaged:'Повреждена',unknown:'Неизвестно'};
export const decisions:Record<PartDecision,string>={compatible:'Применима',incompatible:'Не применима',inspection_required:'Требуется осмотр'};
export const validPartsId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
function obj(v:unknown,keys:string[]):Record<string,unknown>|null{
  if(!v||typeof v!=='object'||Array.isArray(v))return null;
  const r=v as Record<string,unknown>;
  return Object.keys(r).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(r,k))?r:null;
}
function integer(v:unknown,min:number,max:number):v is number{
  return typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
}
function text(v:unknown,max:number):v is string{
  return typeof v==='string'&&v.length<=max&&v.trim()===v&&v.length>0&&!/[\u0000-\u001f\u007f]/.test(v);
}
export function decodePartRow(raw:unknown):PartRow|null{
  const v=obj(raw,['id','name','article','quantity','condition','photoIds']);
  if(!v||!validPartsId(v.id)||!text(v.name,200)||(v.article!==null&&!text(v.article,100))||
    !integer(v.quantity,1,10000)||!['new','used','damaged','unknown'].includes(v.condition as string)||
    !Array.isArray(v.photoIds)||v.photoIds.length>5||!v.photoIds.every(validPartsId)||new Set(v.photoIds).size!==v.photoIds.length)return null;
  return {id:v.id,name:v.name,article:v.article as string|null,quantity:v.quantity,condition:v.condition as PartCondition,photoIds:[...v.photoIds]};
}
function decodeReview(raw:unknown):PartReview|null{
  const v=obj(raw,['partId','decision','note','atMs']);
  if(!v||!validPartsId(v.partId)||!['compatible','incompatible','inspection_required'].includes(v.decision as string)||
    (v.note!==null&&!text(v.note,500))||!integer(v.atMs,0,8640000000000000))return null;
  return {partId:v.partId,decision:v.decision as PartDecision,note:v.note as string|null,atMs:v.atMs};
}
export function decodePartsView(raw:unknown):PartsView|null{
  const v=obj(raw,['scopeEpoch','assignmentEpoch','revision','listRevision','items','reviews','canReplace','canReview']);
  if(!v||!validPartsId(v.scopeEpoch)||(v.assignmentEpoch!==null&&!validPartsId(v.assignmentEpoch))||
    !integer(v.revision,0,500)||!integer(v.listRevision,0,v.revision)||!Array.isArray(v.items)||v.items.length>50||
    !Array.isArray(v.reviews)||v.reviews.length>50||typeof v.canReplace!=='boolean'||typeof v.canReview!=='boolean'||
    v.canReplace===v.canReview||v.canReview!==(v.assignmentEpoch!==null))return null;
  const items:PartRow[]=[],reviews:PartReview[]=[];
  const itemIds=new Set<string>(),reviewIds=new Set<string>();
  for(const rawPart of v.items){const p=decodePartRow(rawPart);if(!p||itemIds.has(p.id))return null;itemIds.add(p.id);items.push(p);}
  for(const rawReview of v.reviews){const r=decodeReview(rawReview);if(!r||!itemIds.has(r.partId)||reviewIds.has(r.partId))return null;reviewIds.add(r.partId);reviews.push(r);}
  if((v.revision===0&&(v.listRevision!==0||items.length||reviews.length))||(v.revision>0&&v.listRevision===0)||
    (v.revision===v.listRevision&&reviews.length>0)||reviews.length>v.revision-v.listRevision)return null;
  return {scopeEpoch:v.scopeEpoch,assignmentEpoch:v.assignmentEpoch as string|null,revision:v.revision,listRevision:v.listRevision,
    items,reviews,canReplace:v.canReplace,canReview:v.canReview};
}
export function decodePartsReceipt(raw:unknown,expected:number):boolean{
  const v=obj(raw,['recordedRevision','duplicate']);
  return !!v&&integer(expected,0,499)&&v.recordedRevision===expected+1&&typeof v.duplicate==='boolean';
}
export function buildReplace(view:PartsView,requestId:string,items:unknown[]){
  if(!view.canReplace||view.revision>=500||!validPartsId(requestId)||items.length>50)throw Error('Недоступно редактирование');
  const normalized:PartRow[]=[],ids=new Set<string>();
  for(const raw of items){const p=decodePartRow(raw);if(!p||ids.has(p.id))throw Error('Проверьте данные деталей');ids.add(p.id);normalized.push(p);}
  return {action:'replace' as const,scopeEpoch:view.scopeEpoch,requestId,expectedRevision:view.revision,items:normalized};
}
export function buildReview(view:PartsView,requestId:string,partId:string,decision:PartDecision,note:string|null){
  if(!view.canReview||!view.assignmentEpoch||view.revision>=500||!validPartsId(requestId)||!view.items.some(p=>p.id===partId)||
    !Object.prototype.hasOwnProperty.call(decisions,decision)||(note!==null&&!text(note,500)))throw Error('Недоступно подтверждение');
  return {action:'review' as const,scopeEpoch:view.scopeEpoch,assignmentEpoch:view.assignmentEpoch,requestId,expectedRevision:view.revision,review:{partId,decision,note}};
}
