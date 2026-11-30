import {parseMoscowDeadline} from './fleetDefectCommands.ts';
export type Scope={organizationId:string;vehicleId:string;observationId:string};
export type Kind='recorded'|'confirmed'|'withdrawn';
export type SourceType='inspection'|'repair_record'|'operator_observation';
export type SourceChoice={id:string;type:SourceType;label:string};
export type Observation={fromMs:number;toMs:number;state:'ready'|'down';sourceType:SourceType;sourceRef:string;reason:string};
export type Detail={scope:Scope;observation:Observation;state:Kind;version:number;events:{eventId:string;kind:Kind;atMs:number;actorId:string}[]};
export type Draft={kind:Kind;from:string;to:string;state:'ready'|'down';sourceRef:string;sourceType:SourceType;note:string};
export type Command={eventId:string;expectedVersion:number;action:{kind:'recorded';observation:Observation}|{kind:'confirmed';basis:string}|{kind:'withdrawn';reason:string}};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const stamp=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8640000000000000;
const note=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=2000;
const types=['inspection','repair_record','operator_observation'];
function observation(v:unknown):Observation|null{
  if(!rec(v)||!stamp(v.fromMs)||!stamp(v.toMs)||v.toMs<=v.fromMs||v.toMs-v.fromMs>366*86400000||
    (v.state!=='ready'&&v.state!=='down')||!types.includes(String(v.sourceType))||!uuid(v.sourceRef)||!note(v.reason))return null;
  return {fromMs:v.fromMs,toMs:v.toMs,state:v.state,sourceType:v.sourceType as SourceType,sourceRef:v.sourceRef,reason:v.reason};
}
const same=(a:Observation,b:Observation)=>a.fromMs===b.fromMs&&a.toMs===b.toMs&&a.state===b.state&&a.sourceType===b.sourceType&&a.sourceRef===b.sourceRef&&a.reason===b.reason;
export function decodeObservation(raw:unknown,s:Scope):Detail|null{
  if(!rec(raw)||!rec(raw.scope)||
    raw.roadworthiness!=='not_assessed'||!Array.isArray(raw.events)||raw.events.length<1||raw.events.length>3||raw.version!==raw.events.length)return null;
  const rawScope=raw.scope;if(Object.entries(s).some(([k,v])=>rawScope[k]!==v))return null;
  const o=observation(raw.observation);if(!o)return null;
  const events:Detail['events']=[],seen=new Set<string>();let state:Kind='recorded',previous=-1;
  for(const [i,e] of raw.events.entries()){
    if(!rec(e)||!uuid(e.eventId)||!uuid(e.actorId)||seen.has(e.eventId)||!stamp(e.atMs)||e.atMs<previous)return null;
    if(i===0){const first=observation(e.observation);if(e.kind!=='recorded'||!first||!same(first,o)||o.toMs>e.atMs)return null;}
    else if(e.kind==='confirmed'){if(state!=='recorded'||i!==1||!note(e.basis))return null;state='confirmed';}
    else if(e.kind==='withdrawn'){if(state==='withdrawn'||!note(e.reason))return null;state='withdrawn';}
    else return null;
    events.push({eventId:e.eventId,actorId:e.actorId,atMs:e.atMs,kind:e.kind as Kind});seen.add(e.eventId);previous=e.atMs;
  }
  return raw.state===state?{scope:{...s},observation:o,state,version:events.length,events}:null;
}
export function observationActions(d:Detail|null,allowed:readonly Kind[]):Kind[]{
  const options:Kind[]=!d?['recorded']:d.state==='recorded'?['confirmed','withdrawn']:d.state==='confirmed'?['withdrawn']:[];
  return options.filter(k=>allowed.includes(k));
}
export function buildObservationCommand(d:Detail|null,allowed:readonly Kind[],draft:Draft,choices:readonly SourceChoice[],eventId:string,now:number):Command|null{
  if(!uuid(eventId)||!stamp(now)||!observationActions(d,allowed).includes(draft.kind)||!note(draft.note.trim()))return null;
  const n=draft.note.trim();
  if(draft.kind==='confirmed')return {eventId,expectedVersion:d!.version,action:{kind:'confirmed',basis:n}};
  if(draft.kind==='withdrawn')return {eventId,expectedVersion:d!.version,action:{kind:'withdrawn',reason:n}};
  const fromMs=parseMoscowDeadline(draft.from),toMs=parseMoscowDeadline(draft.to);
  if(fromMs===null||toMs===null||toMs>now||!choices.some(c=>c.id===draft.sourceRef&&c.type===draft.sourceType))return null;
  const o=observation({fromMs,toMs,state:draft.state,sourceType:draft.sourceType,sourceRef:draft.sourceRef,reason:n});
  return o?{eventId,expectedVersion:0,action:{kind:'recorded',observation:o}}:null;
}
export function verifyObservationAck(raw:unknown,s:Scope,c:Command):Detail|null{
  const d=decodeObservation(raw,s);
  if(!d||!rec(raw)||raw.eventId!==c.eventId||d.version<c.expectedVersion+1||
    d.events[c.expectedVersion]?.eventId!==c.eventId||d.events[c.expectedVersion]?.kind!==c.action.kind)return null;
  const event=(raw.events as Record<string,unknown>[])[c.expectedVersion];
  if(c.action.kind==='recorded'){const o=observation(event.observation);if(!o||!same(o,c.action.observation))return null;}
  else if(c.action.kind==='confirmed'&&event.basis!==c.action.basis)return null;
  else if(c.action.kind==='withdrawn'&&event.reason!==c.action.reason)return null;
  return d;
}
export function decodeObservationPage(raw:unknown,r:{organizationId:string;vehicleId:string;fromMs:number;toMs:number},after:string|null){
  if(!rec(raw)||!rec(raw.scope)||raw.after!==after||!Array.isArray(raw.items)||raw.items.length>20||
    (raw.nextAfter!==null&&!uuid(raw.nextAfter)))return null;
  const s=raw.scope;if(Object.entries(r).some(([k,v])=>s[k]!==v))return null;
  let previous=after;const items:Detail[]=[];
  for(const x of raw.items){
    if(!rec(x)||!rec(x.scope)||!uuid(x.scope.observationId)||(previous!==null&&x.scope.observationId<=previous))return null;
    const d=decodeObservation(x,{organizationId:r.organizationId,vehicleId:r.vehicleId,observationId:x.scope.observationId});
    if(!d||d.observation.fromMs>=r.toMs||d.observation.toMs<=r.fromMs)return null;
    items.push(d);previous=d.scope.observationId;
  }
  if(raw.nextAfter!==null&&(items.length!==20||raw.nextAfter!==previous))return null;
  return {items,nextAfter:raw.nextAfter as string|null};
}
