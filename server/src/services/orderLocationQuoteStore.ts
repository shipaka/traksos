import {randomUUID,createHash} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import {proposeLocationChange,type LocationOrderSnapshot,type LocationTariffEvidence,type RoadLocation} from '../domain/orderLocationConsent.ts';
import {createLocationPolicies,type LockedLocationQuoteReader,type LocationQuoteLookup} from './orderLocationPolicies.ts';
import type {LocationIssueScope,LocationIssueCommand} from './orderLocationProposalStore.ts';

/** Canonical server calculation must use the existing pricing engine and a
 * durable, monotonic tariff revision under shared locks. No cached settings,
 * client amounts, network effects, or renewal of the original quote. */
export type LockedLocationCalculation=(q:Queryable,o:Readonly<LocationOrderSnapshot>,
  l:Readonly<RoadLocation>)=>Promise<{tariffRevision:string;callOut:number;verified:boolean}|null>;
type Row={order_id:string;owner_id:string;request_id:string;quote_id:string;quote:LocationTariffEvidence;digest:string};
type Prepared={kind:'blocked'}|{kind:'prepared'|'duplicate';quote:LocationTariffEvidence};
const blocked={kind:'blocked'} as const;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const key=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$/.test(v);
const rev=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(v);
const same=(a:RoadLocation,b:Readonly<RoadLocation>)=>!!a&&!!b&&a.lat===b.lat&&a.lng===b.lng&&a.regionId===b.regionId&&a.zoneId===b.zoneId;
const amount=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=2147483647;
function digest(owner:string,request:string,q:LocationTariffEvidence):string{
  return createHash('sha256').update(JSON.stringify(['location-quote-v1',owner,request,q.orderId,q.orderRevision,
    q.quoteId,q.tariffRevision,q.location.lat,q.location.lng,q.location.regionId,q.location.zoneId,
    q.callOut,q.currency,q.issuedAtMs,q.expiresAtMs,q.verified])).digest('hex');
}
async function clock(q:Queryable):Promise<number>{
  const v=(await q.one<{ms:string}>('select floor(extract(epoch from clock_timestamp())*1000)::text as ms'))?.ms;
  const n=typeof v==='string'&&/^\d{1,16}$/.test(v)?Number(v):NaN;
  if(!Number.isSafeInteger(n)||n<0||n>8_640_000_000_000_000)throw new Error('location_quote_clock_invalid');
  return n;
}
const fields='order_id,owner_id,request_id,quote_id,quote,digest';
async function find(q:Queryable,o:Readonly<LocationOrderSnapshot>,ref:Readonly<LocationQuoteLookup>):Promise<Row|null>{
  return ref.kind==='issue'
    ?q.one<Row>(`select ${fields} from order_location_quotes where order_id=$1 and owner_id=$2 and request_id=$3 for update`,[o.orderId,o.ownerId,ref.requestId])
    :q.one<Row>(`select ${fields.split(',').map(f=>'c.'+f).join(',')} from order_location_quotes c
      join order_location_proposals p on p.order_id=c.order_id and p.issued_by=c.owner_id and p.issue_request_id=c.request_id
      where c.order_id=$1 and c.owner_id=$2 and c.quote_id=$3 and p.proposal_id=$4
        and p.proposal->>'quoteId'=c.quote_id::text for update of c`,[o.orderId,o.ownerId,ref.quoteId,ref.proposalId]);
}
async function validate(q:Queryable,row:Row,o:Readonly<LocationOrderSnapshot>,l:Readonly<RoadLocation>,
  ref:Readonly<LocationQuoteLookup>,calculate:LockedLocationCalculation):Promise<LocationTariffEvidence|null>{
  const p=row.quote;
  if(!p||!p.location||row.order_id!==o.orderId||row.owner_id!==o.ownerId||!key(row.request_id)||
    !uuid(row.quote_id)||row.quote_id!==p.quoteId||p.orderId!==o.orderId||p.orderRevision!==o.revision||
    !rev(p.tariffRevision)||!amount(p.callOut)||!same(p.location,l)||!hash(row.digest)||
    (ref.kind==='issue'?row.request_id!==ref.requestId:p.quoteId!==ref.quoteId||p.tariffRevision!==ref.tariffRevision)||
    row.digest!==digest(row.owner_id,row.request_id,p))return null;
  const now=await clock(q);
  if(p.expiresAtMs-p.issuedAtMs>300000||!proposeLocationChange(o,p,'quote-check',now))return null;
  const current=await calculate(q,o,l);
  const end=await clock(q);
  if(!current||current.verified!==true||current.tariffRevision!==p.tariffRevision||current.callOut!==p.callOut||
    end<now||end>=p.expiresAtMs)return null;
  return structuredClone(p);
}
/** Default-off preparation is separate from proposal issuance. A blocked
 * proposal cannot cause a new quote write through the read-only reader. */
export class OrderLocationQuoteStore {
  constructor(private db:Db,private calculate:LockedLocationCalculation,private enabled=false){}
  readonly read:LockedLocationQuoteReader=async(q,o,l,ref)=>{
    if(!this.enabled||this.db.driver!=='pg'||!o||!uuid(o.orderId)||!uuid(o.ownerId)||
      !ref||(ref.kind==='issue'?!key(ref.requestId):ref.kind!=='decision'||!uuid(ref.quoteId)||!uuid(ref.proposalId)||!rev(ref.tariffRevision)))return null;
    const row=await find(q,o,ref);
    return row?validate(q,row,o,l,ref,this.calculate):null;
  };
  async prepare(scope:LocationIssueScope,command:LocationIssueCommand):Promise<Prepared>{
    if(!this.enabled||this.db.driver!=='pg'||!scope||!uuid(scope.orderId)||!uuid(scope.actorId)||
      !hash(scope.sessionHash)||!command||!key(command.requestId)||!command.location)return blocked;
    const s=Object.freeze({...scope}),requestId=command.requestId,l=Object.freeze({...command.location});
    return this.db.tx<Prepared>(async q=>{
      // T8 takes the real order, authority, finance and revision locks,
      // then rechecks them. No writes in its calculation callback.
      const state:{kind:'prepared'|'duplicate'|null}={kind:null};
      const policies=createLocationPolicies(async(t,o,point,ref)=>{
        if(ref.kind!=='issue'||ref.requestId!==requestId)return null;
        const old=await find(t,o,ref);
        if(old){state.kind='duplicate';return validate(t,old,o,point,ref,this.calculate);}
        const current=await this.calculate(t,o,point),now=await clock(t);
        if(!current||current.verified!==true||!rev(current.tariffRevision)||!amount(current.callOut))return null;
        const p:LocationTariffEvidence={orderId:o.orderId,orderRevision:o.revision,quoteId:randomUUID(),
          tariffRevision:current.tariffRevision,location:{...point},callOut:current.callOut,currency:'RUB',
          issuedAtMs:now,expiresAtMs:now+300000,verified:true};
        state.kind='prepared';return p;
      });
      const e=await policies.issue(q,s,l,requestId);
      if(!e||!state.kind)return blocked;
      const p=e.quote,now=await clock(q);
      if(now<p.issuedAtMs||now>=p.expiresAtMs||now>=e.sessionExpiresAtMs)return blocked;
      if(state.kind==='duplicate')return {kind:'duplicate',quote:p};
      const saved=await q.one<{quote_id:string}>(`insert into order_location_quotes
        (order_id,owner_id,request_id,quote_id,quote,digest) values($1,$2,$3,$4,$5::jsonb,$6) returning quote_id`,
        [s.orderId,s.actorId,requestId,p.quoteId,JSON.stringify(p),digest(s.actorId,requestId,p)]);
      if(saved?.quote_id!==p.quoteId)throw new Error('location_quote_insert_conflict');
      const end=await clock(q);
      if(end<now||end>=p.expiresAtMs||end>=e.sessionExpiresAtMs)throw new Error('location_quote_expired_during_write');
      return {kind:'prepared',quote:p};
    });
  }
}
