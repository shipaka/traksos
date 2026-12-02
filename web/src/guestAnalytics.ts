// Guest-only analytics transport. Importing this module performs NO collection,
// network request, persistent storage or DOM inspection.
export const guestServiceIds=['electric','diag','air','autonomy','tyre','hydraulics','tow','consult','ecu','van','sto','parts','insurance','inspection','sos','driver_air'] as const;
export type GuestServiceId=typeof guestServiceIds[number];
export type GuestEventKind='view'|'click'|'search_start'|'card_open'|'form_start'|'call_attempt';
const services=new Set<string>(guestServiceIds);
const kinds=new Set<string>(['view','click','search_start','card_open','form_start','call_attempt']);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
type Grant={sessionId:string;expiresAt:string;policyRevision:string};
type Observation={eventId:string;chainId:string;serviceId:GuestServiceId;kind:GuestEventKind};
export interface GuestAnalyticsDependencies {
  /** Explicit guest-only, approved consent UI and privacy settings must gate this. */
  eligible:()=>boolean;
  post:(action:'consent'|'events'|'revoke',body:unknown)=>Promise<unknown>;
  randomId:()=>string;
  now:()=>number;
}
export function createGuestAnalytics(d:GuestAnalyticsDependencies){
  let grant:Grant|null=null;
  let generation=0;
  let starting=false;
  let pending:Observation[]=[];
  let sending=false;
  const pendingRevocations=new Set<string>();
  function active(){return !!grant&&Date.parse(grant.expiresAt)>d.now()&&d.eligible();}
  async function revoke(id:string){
    pendingRevocations.add(id);
    try{
      const result=await d.post('revoke',{sessionId:id}) as {ok?:boolean}|null;
      if(result?.ok!==true)return false;
      pendingRevocations.delete(id);return true;
    }catch{return false;}
  }
  async function stop(){
    generation++;
    pending=[];
    const id=grant?.sessionId;
    grant=null;
    if(id)pendingRevocations.add(id);
    const results=await Promise.all([...pendingRevocations].map(revoke));
    return results.every(Boolean);
  }
  async function consent(policyRevision:string){
    if(starting||!d.eligible()||!/^[a-z0-9][a-z0-9._-]{0,39}$/i.test(policyRevision))return false;
    starting=true;
    try{
      const epoch=++generation;
      pending=[];
      if(grant)pendingRevocations.add(grant.sessionId);
      grant=null;
      const cleared=await Promise.all([...pendingRevocations].map(revoke));
      if(epoch!==generation||!d.eligible()||!cleared.every(Boolean))return false;
      const value=await d.post('consent',{consent:true,policyRevision}) as Partial<Grant>|null;
      if(!value||typeof value.sessionId!=='string'||!uuid.test(value.sessionId))return false;
      if(epoch!==generation||!d.eligible()||value.policyRevision!==policyRevision||
        typeof value.expiresAt!=='string'||!(Date.parse(value.expiresAt)>d.now())){
        await revoke(value.sessionId);return false;
      }
      grant={sessionId:value.sessionId,expiresAt:value.expiresAt,policyRevision};
      return true;
    }catch{return false;}finally{starting=false;}
  }
  function newChain():string|null{
    if(!active())return null;
    const id=d.randomId();
    return uuid.test(id)?id:null;
  }
  function observe(serviceId:GuestServiceId,kind:GuestEventKind,chainId:string){
    if(!active()||!services.has(serviceId)||!kinds.has(kind)||!uuid.test(chainId)||pending.length>=100)return false;
    const eventId=d.randomId();
    if(!uuid.test(eventId))return false;
    pending.push({eventId,chainId,serviceId,kind});
    return true;
  }
  async function flush(){
    if(sending||!active()||!grant||!pending.length)return false;
    const current=grant;
    const epoch=generation;
    const batch=pending.slice(0,20);
    sending=true;
    try{
      const result=await d.post('events',{sessionId:current.sessionId,events:batch}) as {status?:string}|null;
      if(epoch!==generation)return false;
      if(result?.status!=='stored')return false;
      pending.splice(0,batch.length);
      return true;
    }catch{return false;}finally{sending=false;}
  }
  return {consent,newChain,observe,flush,stop};
}
