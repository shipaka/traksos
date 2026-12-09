export type StageEvent={type:string;created_at:string;actor_id?:string|null};
const stages:Record<string,string>={
  dispatch_started:'searching',retry:'searching',accepted:'accepted',depart:'en_route',
  arrive:'arrived',start_work:'working',amount_proposed:'awaiting_confirmation',
  amount_confirmed:'completed',completed:'completed',confirm:'completed',resolved_complete:'completed',
};
export function orderedStageEvents(events:StageEvent[]|null|undefined):StageEvent[]{
  return (Array.isArray(events)?events:[]).filter(e=>e&&typeof e.type==='string'&&typeof e.created_at==='string'&&Number.isFinite(Date.parse(e.created_at)))
    .sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at));
}
export function stageEvidence(events:StageEvent[]|null|undefined):Map<string,string>{
  const result=new Map<string,string>();
  for(const event of orderedStageEvents(events)){
    if(event.type==='retry'||event.type==='performer_dropped')result.clear();
    if(event.type==='performer_dropped')continue;
    const stage=Object.hasOwn(stages,event.type)?stages[event.type]:undefined;
    if(stage)result.set(stage,event.created_at);
  }
  return result;
}
export function clientConfirmed(status:string,events:StageEvent[]|null|undefined):boolean{
  if(status!=='completed')return false;
  let confirmed=false;
  for(const event of orderedStageEvents(events)){
    if(['retry','performer_dropped','amount_proposed','amount_disputed','emergency_disputed','resolved_complete','resolved_cancel'].includes(event.type))confirmed=false;
    if(event.type==='amount_confirmed'||event.type==='emergency_client_accepted')confirmed=true;
  }
  return confirmed;
}
export function stageDateLabel(at:string):string{
  return new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(at));
}
export function validAdminReason(value:string):boolean{
  return value.trim().length>=3;
}
export function needsCompletionTimestamp(at:string,events:StageEvent[]):boolean{
  const time=Date.parse(at);
  return Number.isFinite(time)&&!orderedStageEvents(events).some(e=>['amount_confirmed','completed','confirm','resolved_complete'].includes(e.type)&&Date.parse(e.created_at)===time);
}

export function adminResolved(status:string,events:StageEvent[]|null|undefined):boolean{
  if(status!=='completed')return false;
  let resolved=false;
  for(const event of orderedStageEvents(events)){
    if(['retry','performer_dropped','amount_proposed','amount_confirmed','emergency_disputed','resolved_cancel'].includes(event.type))resolved=false;
    if(event.type==='resolved_complete')resolved=true;
  }
  return resolved;
}
