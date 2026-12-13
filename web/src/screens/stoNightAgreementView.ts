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
    agreement={startMs,endMs,expiresMs,proposedBy,acceptedAtMs,withdrawnAtMs,withdrawnBy};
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

/** Client guidance only: the server remains the authority on the current policy and time. */
export function nightDraft(v:NightView,start:string,end:string,expiry:string){
  const parse=(s:string)=>{try{return localMoscowMs(s);}catch{return null;}};
  const a=parse(start),b=parse(end),e=parse(expiry);
  const duration=a!==null&&b!==null&&b>a?(b-a)/60000:null;
  let startError='',endError='',expiryError='';
  if(start&&a===null)startError='Проверьте дату начала.';
  if(end&&b===null)endError='Проверьте дату окончания.';
  if(a!==null&&b!==null){
    if(b<=a)endError='Окончание должно быть позже начала.';
    else if(duration!==null&&duration>v.policy.maxDurationMinutes)endError='Превышена допустимая длительность.';
    else{
      const day=86400000,offset=10800000,localStart=a+offset,localEnd=b+offset,midnight=Math.floor(localStart/day)*day;
      if(![midnight-day,midnight].some(m=>localStart>=m+v.policy.startMinute*60000&&localEnd<=m+day+v.policy.endMinute*60000))
        endError='Весь интервал должен быть внутри ночного окна СТО.';
    }
  }
  if(expiry&&e===null)expiryError='Проверьте срок подтверждения.';
  else if(e!==null&&e<=v.observedAtMs)expiryError='Срок должен быть позже времени последнего чтения сервера.';
  else if(e!==null&&a!==null&&e>a)expiryError='Срок подтверждения — не позднее начала.';
  return {a,b,e,duration,startError,endError,expiryError,valid:a!==null&&b!==null&&e!==null&&!startError&&!endError&&!expiryError};
}
export function sameNightVersion(a:NightView,b:NightView){
  return a.latestRevision===b.latestRevision&&a.binding.bookingId===b.binding.bookingId&&
    a.binding.centerId===b.binding.centerId&&a.binding.bookingRevision===b.binding.bookingRevision&&
    a.binding.scheduleRevision===b.binding.scheduleRevision&&a.party===b.party;
}
/** POST returns {agreement,state}, not a complete read snapshot. Match the exact requested revision and intent. */
export function nightReceiptMatches(raw:unknown,v:NightView,kind:'propose'|'accept'|'withdraw',draft?:ReturnType<typeof nightDraft>){
  try{
    const x=obj(raw),a=obj(x.agreement);
    if(a.revision!==v.latestRevision+1||Object.entries(v.binding).some(([k,val])=>a[k]!==val))return false;
    const observedAtMs=kind==='accept'?a.acceptedAtMs:kind==='withdraw'?a.withdrawnAtMs:a.proposedAtMs;
    const decoded=decodeNight({...v,observedAtMs,latestRevision:a.revision,state:x.state,agreement:a},v.binding.bookingId,v.party);
    const next=decoded.agreement,prior=v.agreement;
    if(!next)return false;
    if(kind==='propose')return decoded.state==='pending'&&next.proposedBy===v.party&&next.startMs===draft?.a&&next.endMs===draft?.b&&next.expiresMs===draft?.e;
    if(!prior||next.startMs!==prior.startMs||next.endMs!==prior.endMs||next.expiresMs!==prior.expiresMs||next.proposedBy!==prior.proposedBy)return false;
    return kind==='accept'?decoded.state==='confirmed'&&next.acceptedAtMs!==null:
      decoded.state==='withdrawn'&&next.withdrawnBy===v.party&&next.acceptedAtMs===prior.acceptedAtMs;
  }catch{return false;}
}

/** A matching authoritative GET can resolve a lost acceptance, not a different proposal. */
export function sameAcceptedNightRevision(before:NightView,after:NightView){
  const a=before.agreement,b=after.agreement;
  return !!a&&!!b&&before.state==='pending'&&after.state==='confirmed'&&after.latestRevision===before.latestRevision+1&&
    Object.entries(before.binding).every(([k,v])=>after.binding[k as keyof NightView['binding']]===v)&&before.party===after.party&&
    b.proposedBy===a.proposedBy&&b.startMs===a.startMs&&b.endMs===a.endMs&&b.expiresMs===a.expiresMs&&b.acceptedAtMs!==null;
}
