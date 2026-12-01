// Optional panel contract. Parent must issue/invalidate capabilities from
// current server authorization, never from a role label or localStorage.
export type PartsGrant=Readonly<{accountId:string;organizationId:string;vehicleId:string;
  sheetId:string;revision:number;sessionEpoch:string;generation:number;canRead:true;canRequestReview:boolean}>;
type Line={lineId:string;defectId:string;catalogPartId:string;article:string;quantity:number;component:string;
  state:'needs_compatibility'|'incompatible'|'needs_mechanic_confirmation'|'confirmed_for_planning'};
type Group={skuId:string;demandRef:string;required:number;sourceLineIds:string[];
  status:'unknown'|'covered'|'planned'|'shortfall';remaining:number|null;suggestedStock:number|null;additionalShortfall:number|null};
export type PartsView={lines:Line[];groups:Group[];unlinkedLineIds:string[];
  state:'unavailable'|'partial'|'linked'};
export type PartsEnvelope=Readonly<{grant:PartsGrant;receivedAt:number;projection:unknown;demand:unknown}>;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:unknown,keys:string[]):x is Record<string,unknown>=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const label=(x:unknown):x is string=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=160;
const int=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const nullableCount=(x:unknown)=>x===null||int(x,0,100000);
const keys=['accountId','organizationId','vehicleId','sheetId','revision','sessionEpoch','generation','canRead','canRequestReview'];
function validGrant(x:unknown):x is PartsGrant{
  return exact(x,keys)&&[x.accountId,x.organizationId,x.vehicleId,x.sheetId,x.sessionEpoch].every(id)&&
    int(x.revision,1,10000)&&int(x.generation,1,Number.MAX_SAFE_INTEGER)&&x.canRead===true&&typeof x.canRequestReview==='boolean';
}
export function samePartsGrant(a:unknown,b:unknown):boolean{
  return validGrant(a)&&validGrant(b)&&keys.every(k=>a[k as keyof PartsGrant]===b[k as keyof PartsGrant]);
}
const lineKeys=['lineId','defectId','catalogPartId','article','quantity','component','state'];
const states=['needs_compatibility','incompatible','needs_mechanic_confirmation','confirmed_for_planning'];
const groupKeys=['skuId','demandRef','required','sourceLineIds','status','remaining','suggestedStock','additionalShortfall'];
function decodeLine(x:unknown):Line|null{
  if(!exact(x,lineKeys)||![x.lineId,x.defectId,x.catalogPartId].every(id)||!label(x.article)||!label(x.component)||
    !int(x.quantity,1,10000)||typeof x.state!=='string'||!states.includes(x.state))return null;
  return {...x} as Line;
}
function decodeGroup(x:unknown):Group|null{
  if(!exact(x,groupKeys)||!id(x.skuId)||!id(x.demandRef)||!int(x.required,1,100000)||
    !Array.isArray(x.sourceLineIds)||x.sourceLineIds.length<1||x.sourceLineIds.length>100||
    !x.sourceLineIds.every(id)||typeof x.status!=='string'||!['unknown','covered','planned','shortfall'].includes(x.status)||
    ![x.remaining,x.suggestedStock,x.additionalShortfall].every(nullableCount))return null;
  const g=x as Group;
  if(g.status==='unknown'?(g.remaining!==null||g.suggestedStock!==null||g.additionalShortfall!==null):
    (g.remaining===null||g.suggestedStock===null||g.additionalShortfall===null||
      g.remaining>g.required||g.suggestedStock+g.additionalShortfall>g.remaining))return null;
  return {...g,sourceLineIds:[...g.sourceLineIds]};
}
// Provisional 30s display age, measured by parent's monotonic clock.
// No cache, no local authorization, no reconstruction of missing data.
export function decodePartsView(grant:unknown,envelope:PartsEnvelope|null,now:number):PartsView|null{
  if(!validGrant(grant)||!envelope||!samePartsGrant(grant,envelope.grant)||
    !Number.isFinite(now)||!Number.isFinite(envelope.receivedAt)||envelope.receivedAt<0||
    now<envelope.receivedAt||now-envelope.receivedAt>=30000)return null;
  const p=envelope.projection,d=envelope.demand;
  if(!exact(p,['sheetId','revision','lines'])||p.sheetId!==grant.sheetId||p.revision!==grant.revision||
    !Array.isArray(p.lines)||p.lines.length>200)return null;
  if(!exact(d,['sheetId','revision','state','groups','unlinkedLineIds','reservationCreated','purchaseCreated'])||
    d.sheetId!==grant.sheetId||d.revision!==grant.revision||
    d.reservationCreated!==false||d.purchaseCreated!==false||
    typeof d.state!=='string'||!['unavailable','partial','linked'].includes(d.state)||
    !Array.isArray(d.groups)||d.groups.length>100||!Array.isArray(d.unlinkedLineIds)||d.unlinkedLineIds.length>200||
    !d.unlinkedLineIds.every(id))return null;
  const lines:Line[]=[],groups:Group[]=[],byLine=new Map<string,Line>(),seen=new Set<string>(),skus=new Set<string>(),refs=new Set<string>();
  for(const raw of p.lines){const l=decodeLine(raw);if(!l||byLine.has(l.lineId))return null;byLine.set(l.lineId,l);lines.push(l);}
  for(const raw of d.groups){
    const g=decodeGroup(raw);if(!g||skus.has(g.skuId)||refs.has(g.demandRef))return null;
    skus.add(g.skuId);refs.add(g.demandRef);let sum=0;
    for(const key of g.sourceLineIds){
      const l=byLine.get(key);if(!l||seen.has(key)||l.state!=='confirmed_for_planning'||l.quantity>1000)return null;
      seen.add(key);sum+=l.quantity;
    }
    if(sum!==g.required)return null;groups.push(g);
  }
  for(const key of d.unlinkedLineIds){if(!byLine.has(key)||seen.has(key))return null;seen.add(key);}
  if(seen.size!==lines.length||d.state==='unavailable'&&groups.length!==0||
    d.state==='linked'&&(d.unlinkedLineIds.length!==0||groups.some(g=>g.status==='unknown')))return null;
  return {lines,groups,unlinkedLineIds:[...d.unlinkedLineIds],state:d.state as PartsView['state']};
}
export function reviewSelection(grant:PartsGrant,view:PartsView,lineId:string){
  if(!validGrant(grant)||!grant.canRequestReview)return null;
  const line=view.lines.find(l=>l.lineId===lineId);
  if(!line||!['needs_compatibility','needs_mechanic_confirmation'].includes(line.state))return null;
  const {component:_component,state:_state,...selection}=line;
  return {grant:{...grant},selection};
}
export const partStateLabels:Record<Line['state'],string>={
  needs_compatibility:'Требуется проверка совместимости',incompatible:'Несовместима',
  needs_mechanic_confirmation:'Ожидает подтверждения механика',confirmed_for_planning:'Подтверждена для планирования'
};
