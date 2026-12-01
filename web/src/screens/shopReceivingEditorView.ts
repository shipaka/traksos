import {readReceivingView,type OrderLine,type ReceivingView} from './shopReceivingView.ts';
type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Obj,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const label=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=120&&x===x.trim()&&!/[\p{C}]/u.test(x);
export type EvidenceChoice={referenceId:string;kind:'photo'|'document';label:string};
export type EditorScope=Pick<ReceivingView,'orderId'|'legalScope'|'authorityRevision'|'version'>;
export const editorScope=(v:ReceivingView):EditorScope=>({orderId:v.orderId,legalScope:v.legalScope,authorityRevision:v.authorityRevision,version:v.version});
export function readEditorOptions(raw:unknown,scope:EditorScope):EvidenceChoice[]|null{
  if(!obj(raw)||!exact(raw,['orderId','legalScope','authorityRevision','version','choices'])||
    Object.entries(scope).some(([k,v])=>raw[k]!==v)||!Array.isArray(raw.choices)||raw.choices.length>100)return null;
  const rows:EvidenceChoice[]=[];
  for(const x of raw.choices){
    if(!obj(x)||!exact(x,['referenceId','kind','label'])||!uuid(x.referenceId)||
      !(x.kind==='photo'||x.kind==='document')||!label(x.label)||rows.some(y=>y.referenceId===x.referenceId))return null;
    rows.push({referenceId:x.referenceId,kind:x.kind,label:x.label});
  }
  return rows;
}
export type DraftLine={lineId:string;orderProductId:string;brand:string;article:string;quantity:string;condition:'intact'|'damaged'|'unknown';decision:'accepted'|'held'|'rejected'};
type Common={observedAt:string;evidenceRefs:string[]};
type Observation=Common&({kind:'batch';lines:{lineId:string;orderProductId:string|null;brand:string|null;article:string|null;quantity:number;condition:DraftLine['condition'];decision:DraftLine['decision'];evidenceRefs:string[]}[]}
  |{kind:'return';receiptLineId:string;quantity:number}|{kind:'delivery_closed'});
export type AppendCommand={orderId:string;requestId:string;expectedVersion:number;legalScope:string;authorityRevision:string;observation:Observation};
export type EditorDraft={kind:Observation['kind'];lines:DraftLine[];receiptLineId:string;quantity:string;observedAt:string;references:string[];confirmed:boolean};
export function randomReceivingId(){
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const s=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
  return s.slice(0,8)+'-'+s.slice(8,12)+'-'+s.slice(12,16)+'-'+s.slice(16,20)+'-'+s.slice(20);
}
const quantity=(s:string)=>/^\d{1,4}$/.test(s)&&Number(s)>=1&&Number(s)<=9999?Number(s):null;
export function buildReceivingCommand(v:ReceivingView,d:EditorDraft,choices:EvidenceChoice[],requestId:string):AppendCommand|null{
  if(!d.confirmed||!uuid(requestId)||v.version>=200||d.references.length>20||
    new Set(d.references).size!==d.references.length||d.references.some(r=>!choices.some(c=>c.referenceId===r)))return null;
  const at=new Date(d.observedAt);
  if(!Number.isFinite(at.getTime())||at.getTime()>Date.now())return null;
  const common={observedAt:at.toISOString(),evidenceRefs:[...d.references]};
  let observation:Observation;
  if(d.kind==='batch'){
    if(v.deliveriesClosed||!d.lines.length||d.lines.length>200||new Set(d.lines.map(x=>x.lineId)).size!==d.lines.length)return null;
    const lines:Extract<Observation,{kind:'batch'}>['lines']=[];
    for(const x of d.lines){
      const q=quantity(x.quantity),brand=x.brand.trim()||null,article=x.article.trim()||null;
      const p=v.lines.find(l=>l.productId===x.orderProductId);
      if(!uuid(x.lineId)||q===null||(x.orderProductId!==''&&!p)||(brand!==null&&!label(brand))||(article!==null&&!label(article))||
        !['intact','damaged','unknown'].includes(x.condition)||!['accepted','held','rejected'].includes(x.decision))return null;
      if(x.decision==='accepted'&&(!p||!p.brand||!p.article||p.brand!==brand||p.article!==article||x.condition!=='intact'))return null;
      lines.push({lineId:x.lineId,orderProductId:p?.productId??null,brand,article,quantity:q,condition:x.condition,decision:x.decision,evidenceRefs:[]});
    }
    observation={...common,kind:'batch',lines};
  }else if(d.kind==='return'){
    const q=quantity(d.quantity),r=v.returnChoices.find(x=>x.lineId===d.receiptLineId);
    if(!r||q===null||q>r.remaining||!d.references.length)return null;
    observation={...common,kind:'return',receiptLineId:r.lineId,quantity:q};
  }else if(d.kind==='delivery_closed'){
    if(v.deliveriesClosed||!d.references.length)return null;
    observation={...common,kind:'delivery_closed'};
  }else return null;
  return {orderId:v.orderId,requestId,expectedVersion:v.version,legalScope:v.legalScope,authorityRevision:v.authorityRevision,observation};
}
function stable(x:unknown):string{
  if(Array.isArray(x))return '['+x.map(stable).join(',')+']';
  if(obj(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
  return JSON.stringify(x);
}
export function readReceivingAppend(raw:unknown,cmd:AppendCommand,actorId:string,expected:readonly OrderLine[]):ReceivingView|null{
  if(!obj(raw)||raw.appliedVersion!==cmd.expectedVersion+1||!Array.isArray(raw.events))return null;
  const {appliedVersion:_,...snapshot}=raw;
  const view=readReceivingView(snapshot,cmd.orderId,expected);
  if(!view||view.version<cmd.expectedVersion+1||view.legalScope!==cmd.legalScope||view.authorityRevision!==cmd.authorityRevision)return null;
  const {evidenceRefs,...obs}=cmd.observation;
  const event:Obj={...obs,eventId:cmd.requestId,orderId:cmd.orderId,actorId,sequence:cmd.expectedVersion+1,evidenceCount:evidenceRefs.length};
  if(cmd.observation.kind==='batch')event.lines=cmd.observation.lines.map(({evidenceRefs,...line})=>({...line,evidenceCount:evidenceRefs.length}));
  if(stable(raw.events[cmd.expectedVersion])!==stable(event))return null;
  return view;
}
