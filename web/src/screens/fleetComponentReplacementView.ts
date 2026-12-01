export type ComponentReportScope={organizationId:string;vehicleId:string;fromMs:number;toMs:number};
type Kind='installed'|'removed'|'repositioned';
type Identity={componentId:string;kind:'aggregate'|'battery'|'tire'|'other';label:string;manufacturer:string|null;article:string|null;serial:string|null};
export type ComponentChange={eventId:string;kind:Kind;component:Identity;atMs:number;odometerKm:number|null;
  fromPosition:string|null;toPosition:string|null;evidence:{sourceType:'internal_repair'|'external_repair'|'inspection';sourceRef:string}};
export type ReplacementPair={position:string;removed:ComponentChange;installed:ComponentChange;relation:'same_recorded_repair_position'};
export type ComponentHistoryView={status:'unavailable';reason:string}|{status:'available';changes:ComponentChange[];pairs:ReplacementPair[];
  counts:{installed:number;removed:number;repositioned:number;paired:number};asOfMs:number};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const str=(v:unknown,max=200):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const nullable=(v:unknown):v is string|null=>v===null||str(v);
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const dateMs=(v:unknown):v is number=>uint(v)&&v<=8640000000000000;
const position=(v:unknown):v is string|null=>v===null||(str(v,120)&&/^[A-Z0-9][A-Z0-9_.:/ -]*$/.test(v));
export function componentHistoryPath(s:ComponentReportScope){
  if(!uuid(s.organizationId)||!uuid(s.vehicleId)||!dateMs(s.fromMs)||!dateMs(s.toMs)||
    s.fromMs>=s.toMs||s.toMs-s.fromMs>366*86400000)return null;
  return '/api/fleet/organizations/'+s.organizationId+'/vehicles/'+s.vehicleId+'/component-replacements?'+
    new URLSearchParams({fromMs:String(s.fromMs),toMs:String(s.toMs)}).toString();
}
export function componentHistorySessionKey(session:string,org:string,vehicle:string){
  return session&&uuid(org)&&uuid(vehicle)?JSON.stringify([session,org,vehicle]):null;
}
function decodeChange(v:unknown):ComponentChange|null{
  if(!obj(v)||!uuid(v.eventId)||!dateMs(v.atMs)||(v.odometerKm!==null&&!uint(v.odometerKm))||
    !position(v.fromPosition)||!position(v.toPosition)||!obj(v.component)||!obj(v.evidence))return null;
  const c=v.component,e=v.evidence;
  if(!uuid(c.componentId)||!str(c.label)||!nullable(c.manufacturer)||!nullable(c.article)||!nullable(c.serial)||
    (c.kind!=='aggregate'&&c.kind!=='battery'&&c.kind!=='tire'&&c.kind!=='other')||!uuid(e.sourceRef)||
    (e.sourceType!=='internal_repair'&&e.sourceType!=='external_repair'&&e.sourceType!=='inspection'))return null;
  const k=v.kind;
  if(k!=='installed'&&k!=='removed'&&k!=='repositioned')return null;
  if(k==='installed'?(v.fromPosition!==null||v.toPosition===null):
    k==='removed'?(v.fromPosition===null||v.toPosition!==null):
    (v.fromPosition===null||v.toPosition===null||v.fromPosition===v.toPosition))return null;
  return {eventId:v.eventId,kind:k,component:{componentId:c.componentId,kind:c.kind,label:c.label,
    manufacturer:c.manufacturer,article:c.article,serial:c.serial},atMs:v.atMs,odometerKm:v.odometerKm as number|null,
    fromPosition:v.fromPosition,toPosition:v.toPosition,evidence:{sourceType:e.sourceType,sourceRef:e.sourceRef}};
}
const changeKey=(v:ComponentChange)=>JSON.stringify([v.eventId,v.component.componentId]);
const same=(a:ComponentChange,b:ComponentChange)=>JSON.stringify(a)===JSON.stringify(b);
export function decodeComponentHistory(value:unknown,scope:ComponentReportScope):ComponentHistoryView|null{
  if(!componentHistoryPath(scope)||!obj(value))return null;
  if(value.status==='unavailable'){
    if(value.report!==null||typeof value.reason!=='string'||
      !['no_recorded_stream','history_limit','history_authority_unavailable'].includes(value.reason))return null;
    return {status:'unavailable',reason:value.reason};
  }
  if(value.status!=='available'||value.reason!==null||!obj(value.report))return null;
  const r=value.report;
  if(r.organizationId!==scope.organizationId||r.vehicleId!==scope.vehicleId||
    !obj(r.period)||r.period.fromMs!==scope.fromMs||r.period.toMs!==scope.toMs||
    !dateMs(r.asOfMs)||r.asOfMs<scope.toMs||!uint(r.streamVersion)||r.streamVersion>10000||
    r.scope!=='recorded_component_stream'||r.purchaseCoverage!=='not_assessed'||
    r.failureCoverage!=='not_assessed'||r.roadworthinessAssessed!==false||
    !Array.isArray(r.changes)||r.changes.length>320000||!Array.isArray(r.pairs)||r.pairs.length>10000||!obj(r.counts))return null;
  const changes:ComponentChange[]=[],byKey=new Map<string,ComponentChange>();
  const counts={installed:0,removed:0,repositioned:0,paired:0};
  let last=-1;
  for(const raw of r.changes){
    const c=decodeChange(raw);
    if(!c||c.atMs<scope.fromMs||c.atMs>=scope.toMs||c.atMs<last||byKey.has(changeKey(c)))return null;
    last=c.atMs;byKey.set(changeKey(c),c);changes.push(c);counts[c.kind]++;
  }
  const pairs:ReplacementPair[]=[],usedInstalls=new Set<string>(),usedRemovals=new Set<string>();
  for(const raw of r.pairs){
    if(!obj(raw)||raw.relation!=='same_recorded_repair_position'||!position(raw.position)||raw.position===null)return null;
    const a=decodeChange(raw.removed),b=decodeChange(raw.installed);
    if(!a||!b||a.kind!=='removed'||b.kind!=='installed'||a.atMs>b.atMs||
      b.atMs<scope.fromMs||b.atMs>=scope.toMs||a.component.componentId===b.component.componentId||
      a.fromPosition!==raw.position||b.toPosition!==raw.position||a.evidence.sourceType==='inspection'||
      a.evidence.sourceType!==b.evidence.sourceType||a.evidence.sourceRef!==b.evidence.sourceRef)return null;
    const actualB=byKey.get(changeKey(b)),actualA=byKey.get(changeKey(a));
    if(!actualB||!same(actualB,b)||(a.atMs>=scope.fromMs&&(!actualA||!same(actualA,a)))||
      usedInstalls.has(changeKey(b))||usedRemovals.has(changeKey(a)))return null;
    usedInstalls.add(changeKey(b));usedRemovals.add(changeKey(a));pairs.push({position:raw.position,removed:a,installed:b,relation:raw.relation});
  }
  counts.paired=pairs.length;
  if(Object.entries(counts).some(([k,v])=>!obj(r.counts)||r.counts[k]!==v))return null;
  return {status:'available',changes,pairs,counts,asOfMs:r.asOfMs};
}
