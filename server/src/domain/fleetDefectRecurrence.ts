import {projectFleetDefect,type DefectKey,type DefectEvent} from './fleetDefectLifecycle.ts';
export type DefectHistory={key:DefectKey;events:readonly DefectEvent[]};
export type Episode={defectId:string;startEventId:string;startedAtMs:number;closedAtMs:number|null;
  opening:'reported'|'reopened_after_confirmation';confirmationEventId:string|null};
// Namespace distinguishes protocols/manufacturers/code systems. System
// distinguishes ECU/system within that namespace. Never infer equivalence
// from free-text descriptions, similar codes or different namespaces.
export type VerifiedEpisodeIdentity={defectId:string;startEventId:string;namespace:string;system:string;code:string;sourceRef:string};
export type RecurrenceInput={organizationId:string;vehicleId:string;fromMs:number;toMs:number;asOfMs:number;
  histories:readonly DefectHistory[];identities:readonly VerifiedEpisodeIdentity[];complete:boolean};
const stamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const text=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const fail=():never=>{throw Error('invalid_recurrence_snapshot');};
const norm=(s:string)=>s.trim().toLocaleUpperCase('en-US');
const codeKey=(s:string)=>text(s)&&s.length<=120&&/^[A-Z0-9][A-Z0-9 _./:+-]*$/.test(norm(s));
const epKey=(d:string,e:string)=>JSON.stringify([d,e]);
export function defectEpisodes(histories:readonly DefectHistory[],organizationId:string,vehicleId:string,asOfMs:number):Episode[]{
  if(!text(organizationId)||!text(vehicleId)||!stamp(asOfMs)||histories.length>5000)fail();
  const seen=new Set<string>(),out:Episode[]=[];
  for(const h of histories){
    if(h.key.ownerId!==organizationId||h.key.vehicleId!==vehicleId||seen.has(h.key.defectId)||h.events.length>1000)fail();
    seen.add(h.key.defectId);projectFleetDefect(h.key,h.events,asOfMs);
    let active:Episode|null=null;
    for(const e of h.events){
      if(e.kind==='reported'||(e.kind==='reopened'&&active?.closedAtMs!==null)){
        // A return from awaiting_confirmation keeps the same episode;
        // only a reopening after confirmed resolution starts a new one.
        if(e.kind==='reopened'&&!active)fail();
        active={defectId:h.key.defectId,startEventId:e.id,startedAtMs:e.atMs,closedAtMs:null,
          opening:e.kind==='reported'?'reported':'reopened_after_confirmation',confirmationEventId:null};
        out.push(active);
      }else if(e.kind==='confirmed'){
        if(!active||active.closedAtMs!==null)throw Error('invalid_recurrence_snapshot');
        active.closedAtMs=e.atMs;active.confirmationEventId=e.id;
      }
    }
    if(out.length>10000)fail();
  }
  return out;
}
type Classified=Episode&{identity:VerifiedEpisodeIdentity};
export function findFleetDefectRecurrences(input:RecurrenceInput){
  const {organizationId,vehicleId,fromMs,toMs,asOfMs,histories,identities,complete}=input;
  if(!stamp(fromMs)||!stamp(toMs)||!stamp(asOfMs)||toMs<=fromMs||toMs>asOfMs||typeof complete!=='boolean'||identities.length>10000)fail();
  const episodes=defectEpisodes(histories,organizationId,vehicleId,asOfMs);
  const known=new Map(episodes.map(e=>[epKey(e.defectId,e.startEventId),e]));
  const classified=new Map<string,Classified>(),groups=new Map<string,Classified[]>();
  for(const i of identities){
    const key=epKey(i.defectId,i.startEventId),episode=known.get(key);
    if(!episode||classified.has(key)||!codeKey(i.namespace)||!codeKey(i.system)||!codeKey(i.code)||!text(i.sourceRef))fail();
    const identity={...i,namespace:norm(i.namespace),system:norm(i.system),code:norm(i.code)};
    const row={...episode!,identity};classified.set(key,row);
    const group=JSON.stringify([identity.namespace,identity.system,identity.code]);
    const list=groups.get(group)??[];list.push(row);groups.set(group,list);
  }
  const inPeriod=(e:Episode)=>e.startedAtMs>=fromMs&&e.startedAtMs<toMs;
  const order=(a:Episode,b:Episode)=>a.startedAtMs-b.startedAtMs||a.defectId.localeCompare(b.defectId)||a.startEventId.localeCompare(b.startEventId);
  const repeats:{current:Classified;previous:Classified;gapMs:number}[]=[];
  let observedOverlapCount=0,observedUnclassifiedCount=0,observedEpisodeCount=0;
  for(const e of episodes)if(inPeriod(e)){observedEpisodeCount++;if(!classified.has(epKey(e.defectId,e.startEventId)))observedUnclassifiedCount++;}
  for(const group of groups.values()){
    const sorted=[...group].sort(order);
    const closed=group.filter(e=>e.closedAtMs!==null).sort((a,b)=>a.closedAtMs!-b.closedAtMs!||order(a,b));
    let end=0,latest:Classified|undefined;
    for(let start=0;start<sorted.length;){
      const at=sorted[start].startedAtMs;let next=start+1;
      while(next<sorted.length&&sorted[next].startedAtMs===at)next++;
      // Strict chronology: equal timestamps cannot establish that the
      // earlier defect was resolved before the new report.
      while(end<closed.length&&closed[end].closedAtMs!<at)latest=closed[end++];
      for(let j=start;j<next;j++){
        const current=sorted[j];if(!inPeriod(current))continue;
        // Concurrent/overlapping same-code observations may be duplicates
        // or separate defects, never automatically merge or count as recurrence.
        const overlapping=start-end>0||next-start>1;
        if(overlapping){observedOverlapCount++;continue;}
        if(latest)repeats.push({current,previous:latest,gapMs:at-latest.closedAtMs!});
      }
      start=next;
    }
  }
  repeats.sort((a,b)=>order(b.current,a.current));
  const links=repeats.map(({current,previous,gapMs})=>({
    namespace:current.identity.namespace,system:current.identity.system,code:current.identity.code,
    current:{defectId:current.defectId,startEventId:current.startEventId,startedAtMs:current.startedAtMs,opening:current.opening,sourceRef:current.identity.sourceRef},
    previous:{defectId:previous.defectId,startEventId:previous.startEventId,closedAtMs:previous.closedAtMs!,confirmationEventId:previous.confirmationEventId!,sourceRef:previous.identity.sourceRef},
    gapMs}));
  return {organizationId,vehicleId,period:{fromMs,toMs},complete,
    identityCoverageComplete:complete&&classified.size===episodes.length,
    observedEpisodeCount,observedUnclassifiedCount,observedOverlapCount,observedRepeatCount:links.length,
    items:links.slice(0,100),more:links.length>100,diagnosisCreated:false as const,roadworthinessAssessed:false as const};
}
