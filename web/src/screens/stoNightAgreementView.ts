const states=['pending','confirmed','expired','withdrawn','stale','elapsed'] as const;
type State=typeof states[number];
type Party='station'|'customer';
const invalid=():never=>{throw Error('Некорректное согласование');};
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:invalid();
const id=(x:unknown):string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)?x:invalid();
const integer=(x:unknown,min:number,max=Number.MAX_SAFE_INTEGER):number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max?x:invalid();
const ms=(x:unknown)=>integer(x,0,8640000000000000);
const nullableMs=(x:unknown)=>x===null?null:ms(x);
const party=(x:unknown):Party=>x==='station'||x==='customer'?x:invalid();
const rev=(x:unknown,pattern:RegExp):string=>typeof x==='string'&&pattern.test(x)?x:invalid();
export function decodeNight(v:unknown,bookingId:string,expectedParty:Party){
  const x=obj(v),b=obj(x.binding),p=obj(x.policy);
  if(b.bookingId!==bookingId||party(x.party)!==expectedParty||typeof x.canNegotiate!=='boolean')return invalid();
  const binding={bookingId:id(b.bookingId),centerId:id(b.centerId),
    bookingRevision:rev(b.bookingRevision,/^[1-9][0-9]{0,18}$/),
    scheduleRevision:rev(b.scheduleRevision,/^[1-9][0-9]{0,18}:[a-zA-Z0-9_-]{1,48}$/)};
  const policy={startMinute:integer(p.startMinute,0,1439),endMinute:integer(p.endMinute,0,1439),maxDurationMinutes:integer(p.maxDurationMinutes,1,1440)};
  if(policy.endMinute>=policy.startMinute)return invalid();
  const observedAtMs=ms(x.observedAtMs),latestRevision=integer(x.latestRevision,0);
  const state=x.state===null?null:states.includes(x.state as State)?x.state as State:invalid();
  if((latestRevision===0)!==(state===null)||(!x.canNegotiate&&state!==null&&state!=='stale'))return invalid();
  let agreement=null;
  if(x.agreement!==null){
    const a=obj(x.agreement);
    if(state===null||state==='stale'||a.bookingId!==binding.bookingId||a.centerId!==binding.centerId||
      a.bookingRevision!==binding.bookingRevision||a.scheduleRevision!==binding.scheduleRevision||
      integer(a.revision,1)!==latestRevision)return invalid();
    const startMs=ms(a.startMs),endMs=ms(a.endMs),expiresMs=ms(a.expiresMs),proposedAtMs=ms(a.proposedAtMs),
      acceptedAtMs=nullableMs(a.acceptedAtMs),withdrawnAtMs=nullableMs(a.withdrawnAtMs),
      withdrawnBy=a.withdrawnBy===null?null:party(a.withdrawnBy),proposedBy=party(a.proposedBy);
    if(endMs<=startMs||proposedAtMs>=expiresMs||expiresMs>startMs||proposedAtMs>observedAtMs||
      (acceptedAtMs!==null&&(acceptedAtMs<proposedAtMs||acceptedAtMs>=expiresMs||acceptedAtMs>observedAtMs))||
      (withdrawnAtMs!==null&&(withdrawnAtMs<(acceptedAtMs??proposedAtMs)||withdrawnAtMs>observedAtMs))||
      (withdrawnAtMs===null)!==(withdrawnBy===null))return invalid();
    const actual=withdrawnAtMs!==null?'withdrawn':acceptedAtMs!==null?(observedAtMs>=endMs?'elapsed':'confirmed'):
      (observedAtMs>=expiresMs||observedAtMs>=startMs?'expired':'pending');
    if(state!==actual)return invalid();
    agreement={startMs,endMs,expiresMs,proposedBy,acceptedAtMs,withdrawnAtMs};
  }else if(state!==null&&state!=='stale')return invalid();
  return {binding,policy,observedAtMs,latestRevision,state,agreement,canNegotiate:x.canNegotiate,party:expectedParty};
}
export type NightView=ReturnType<typeof decodeNight>;
export function localMoscowMs(s:string):number{
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s))return invalid();
  const t=Date.parse(s+':00+03:00');
  if(!Number.isFinite(t)||new Date(t+10800000).toISOString().slice(0,16)!==s)return invalid();
  return ms(t);
}
export function nightActions(v:NightView){
  return {propose:v.canNegotiate&&v.state!=='confirmed',
    accept:v.canNegotiate&&v.state==='pending'&&v.agreement?.proposedBy!==v.party,
    withdraw:v.canNegotiate&&(v.state==='pending'||v.state==='confirmed')};
}
