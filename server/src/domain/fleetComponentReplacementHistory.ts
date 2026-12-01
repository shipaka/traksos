import {projectFleetComponents,type ComponentEvent,type ComponentScope,type ComponentIdentity,type ComponentEvidence} from './fleetComponentLifecycle.ts';

export interface ComponentHistoryPeriod {fromMs:number;toMs:number}
type ChangeKind='installed'|'removed'|'repositioned';
interface Change {
  eventId:string;kind:ChangeKind;component:ComponentIdentity;atMs:number;odometerKm:number|null;
  fromPosition:string|null;toPosition:string|null;evidence:ComponentEvidence;
}
interface PairedReplacement {
  position:string;removed:Change;installed:Change;
  /** Same recorded repair and position only; not a new confirmed repair or failure event. */
  relation:'same_recorded_repair_position';
}
const uint=(v:number)=>Number.isSafeInteger(v)&&v>=0;
const key=(p:string)=>p.trim().toLocaleUpperCase('en-US');
const sameRepair=(a:ComponentEvidence,b:ComponentEvidence)=>
  a.sourceType!=='inspection'&&a.sourceType===b.sourceType&&a.sourceRef===b.sourceRef;

/** Read the canonical component stream. Never infer installation from registration,
 * stock issue, a purchase, or a completed order. Reposition is not replacement.
 * No claim of part compatibility, first failure, or lifetime resource.
 */
export function projectComponentReplacementHistory(scope:ComponentScope,events:readonly ComponentEvent[],
  period:ComponentHistoryPeriod,asOfMs:number){
  if(!uint(period.fromMs)||!uint(period.toMs)||period.fromMs>=period.toMs||period.toMs>asOfMs)
    throw new Error('invalid_component_history_period');
  const lifecycle=projectFleetComponents(scope,events,asOfMs); // validates stream first
  const identities=new Map<string,ComponentIdentity>();
  const positions=new Map<string,string>();
  const removedByPosition=new Map<string,Change>();
  const changes:Change[]=[];const pairs:PairedReplacement[]=[];
  const within=(t:number)=>t>=period.fromMs&&t<period.toMs;
  const change=(e:ComponentEvent,kind:ChangeKind,id:string,fromPosition:string|null,toPosition:string|null):Change=>{
    const component=identities.get(id);
    if(!component)throw new Error('invalid_component_projection');
    const c:Change={eventId:e.id,kind,component:{...component},atMs:e.atMs,odometerKm:e.odometerKm,
      fromPosition,toPosition,evidence:{...e.evidence}};
    if(within(e.atMs))changes.push(c);
    return c;
  };
  for(const e of events){
    switch(e.kind){
      case 'registered':identities.set(e.component.componentId,e.component);break;
      case 'installed':{
        const p=key(e.position),c=change(e,'installed',e.componentId,null,p);
        const previous=removedByPosition.get(p);
        if(previous&&previous.component.componentId!==e.componentId&&sameRepair(previous.evidence,c.evidence)&&within(e.atMs)){
          pairs.push({position:p,removed:previous,installed:c,relation:'same_recorded_repair_position'});
        }
        removedByPosition.delete(p);
        positions.set(e.componentId,p);break;
      }
      case 'removed':{
        const p=positions.get(e.componentId);
        if(!p)throw new Error('invalid_component_projection');
        removedByPosition.set(p,change(e,'removed',e.componentId,p,null));
        positions.delete(e.componentId);break;
      }
      case 'repositioned':{
        // All old positions must be read before applying the atomic swap.
        for(const m of e.moves){
          const from=positions.get(m.componentId),to=key(m.position);
          if(!from)throw new Error('invalid_component_projection');
          change(e,'repositioned',m.componentId,from,to);
          // Movement neither constitutes installation of a new physical instance
          // nor permits a later pairing across an intervening occupation.
          removedByPosition.delete(from);removedByPosition.delete(to);
        }
        for(const m of e.moves)positions.set(m.componentId,key(m.position));
        break;
      }
    }
  }
  return {...scope,period:{...period},asOfMs,streamVersion:lifecycle.version,
    scope:'recorded_component_stream' as const,changes,pairs,
    counts:{installed:changes.filter(c=>c.kind==='installed').length,removed:changes.filter(c=>c.kind==='removed').length,
      repositioned:changes.filter(c=>c.kind==='repositioned').length,paired:pairs.length},
    purchaseCoverage:'not_assessed' as const,failureCoverage:'not_assessed' as const,
    roadworthinessAssessed:false as const};
}
