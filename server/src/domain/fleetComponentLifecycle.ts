// P6-05/P8-06/P9-05: physical component history, not purchase history.
export type ComponentScope={organizationId:string;vehicleId:string};
export type ComponentKind='aggregate'|'battery'|'tire'|'other';
export type ComponentIdentity={componentId:string;kind:ComponentKind;label:string;manufacturer:string|null;
  article:string|null;serial:string|null};
export type ComponentEvidence={sourceType:'internal_repair'|'external_repair'|'inspection';sourceRef:string};
type Base={id:string;actorId:string;atMs:number;recordedAtMs:number;odometerKm:number|null;evidence:ComponentEvidence;reason:string};
export type ComponentEvent=Base&(
  |{kind:'registered';component:ComponentIdentity}
  |{kind:'installed';componentId:string;position:string}
  |{kind:'removed';componentId:string}
  |{kind:'repositioned';moves:readonly {componentId:string;position:string}[]}
);
type Episode={position:string;installedAtMs:number;installedOdometerKm:number|null;installedEventId:string;
  removedAtMs:number|null;removedOdometerKm:number|null;removedEventId:string|null};
type Entry={identity:ComponentIdentity;episodes:Episode[]};
export class ComponentHistoryError extends Error{constructor(public readonly code:string){super(code);}}
function fail(code:string):never{throw new ComponentHistoryError(code);}
const text=(v:unknown,n=200):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=n;
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const nullableText=(v:unknown)=>v===null||text(v);
const positionKey=(v:string)=>v.trim().toLocaleUpperCase('en-US');
export function projectFleetComponents(scope:ComponentScope,events:readonly ComponentEvent[],asOfMs:number){
  if(!text(scope.organizationId)||!text(scope.vehicleId)||!uint(asOfMs)||events.length>10000)fail('invalid_component_scope');
  const components=new Map<string,Entry>(),positions=new Map<string,string>(),seen=new Set<string>();
  let lastAt=-1,lastRecorded=-1,lastKm:number|null=null;
  const entry=(id:string)=>components.get(id)??fail('component_not_registered');
  const active=(x:Entry)=>{const a=x.episodes[x.episodes.length-1];return a&&a.removedAtMs===null?a:null;};
  const validPosition=(p:string)=>text(p,120)&&/^[A-Z0-9][A-Z0-9_.:/ -]*$/.test(positionKey(p));
  const open=(x:Entry,p:string,e:ComponentEvent)=>{
    if(!validPosition(p)||active(x)||positions.has(positionKey(p)))fail('component_position_occupied');
    const position=positionKey(p);positions.set(position,x.identity.componentId);
    x.episodes.push({position,installedAtMs:e.atMs,installedOdometerKm:e.odometerKm,installedEventId:e.id,
      removedAtMs:null,removedOdometerKm:null,removedEventId:null});
  };
  const close=(x:Entry,e:ComponentEvent)=>{
    const a=active(x);if(!a)fail('component_not_installed');
    positions.delete(a.position);a.removedAtMs=e.atMs;a.removedOdometerKm=e.odometerKm;a.removedEventId=e.id;
  };
  for(const e of events){
    if(!text(e.id)||seen.has(e.id)||!text(e.actorId)||!text(e.reason,2000)||!uint(e.atMs)||!uint(e.recordedAtMs)||
      e.atMs<lastAt||e.recordedAtMs<lastRecorded||e.atMs>e.recordedAtMs||e.recordedAtMs>asOfMs||
      (e.odometerKm!==null&&(!uint(e.odometerKm)||(lastKm!==null&&e.odometerKm<lastKm)))||
      !e.evidence||!['internal_repair','external_repair','inspection'].includes(e.evidence.sourceType)||!text(e.evidence.sourceRef))
      fail('invalid_component_event');
    seen.add(e.id);lastAt=e.atMs;lastRecorded=e.recordedAtMs;
    if(e.odometerKm!==null)lastKm=e.odometerKm;
    switch(e.kind){
      case 'registered':{
        const c=e.component;
        if(!c||!text(c.componentId)||components.has(c.componentId)||!['aggregate','battery','tire','other'].includes(c.kind)||
          !text(c.label)||!nullableText(c.manufacturer)||!nullableText(c.article)||!nullableText(c.serial))
          fail('invalid_component_identity');
        // A registered identity is not evidence of installation or purchase.
        components.set(c.componentId,{identity:{...c},episodes:[]});break;
      }
      case 'installed':open(entry(e.componentId),e.position,e);break;
      case 'removed':close(entry(e.componentId),e);break;
      case 'repositioned':{
        if(!e.moves.length||e.moves.length>32||new Set(e.moves.map(m=>m.componentId)).size!==e.moves.length||
          new Set(e.moves.map(m=>positionKey(m.position))).size!==e.moves.length)fail('invalid_component_moves');
        const moving=new Set(e.moves.map(m=>m.componentId));
        for(const m of e.moves){
          const x=entry(m.componentId),a=active(x);
          const occupied=positions.get(positionKey(m.position));
          if(!validPosition(m.position)||!a||a.position===positionKey(m.position)||(occupied&&!moving.has(occupied)))
            fail('invalid_component_moves');
        }
        // Atomic swap: close every old position before opening any new one.
        for(const m of e.moves)close(entry(m.componentId),e);
        for(const m of e.moves)open(entry(m.componentId),m.position,e);
        break;
      }
      default:fail('invalid_component_event');
    }
  }
  const items=[...components.values()].map(x=>{
    const current=active(x);
    let knownClosedKm=0,unknownClosedIntervals=0;
    for(const a of x.episodes){
      if(a.removedAtMs===null)continue;
      if(a.installedOdometerKm===null||a.removedOdometerKm===null)unknownClosedIntervals++;
      else{
        knownClosedKm+=a.removedOdometerKm-a.installedOdometerKm;
        if(!uint(knownClosedKm))fail('component_mileage_overflow');
      }
    }
    return {...x.identity,state:current?'installed' as const:x.episodes.length?'removed' as const:'registered' as const,
      currentPosition:current?.position??null,installedAtMs:current?.installedAtMs??null,
      knownClosedKm,unknownClosedIntervals,activeMileageKm:null,
      lifetimeMileageKm:null,remainingResourceKm:null,episodes:x.episodes.map(a=>({...a}))};
  }).sort((a,b)=>a.componentId.localeCompare(b.componentId));
  return {...scope,version:events.length,lastRecordedAtMs:lastRecorded<0?null:lastRecorded,lastOdometerKm:lastKm,
    items,installedCount:positions.size,purchaseCreated:false as const,stockMovementCreated:false as const,roadworthinessAssessed:false as const};
}
