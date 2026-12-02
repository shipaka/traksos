import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import type {FleetDefectPartsSessionAuthority} from './fleetDefectPartsSessionAuthority.ts';

type Policy=ConstructorParameters<typeof FleetDefectPartsSessionAuthority>[0];
type Scope=Parameters<Policy['check']>[1];
type Operation=Parameters<Policy['check']>[3];
const permission=z.object({version:z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),canRequestReview:z.boolean()}).strict();
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const sheet=z.object({revision:z.number().int().min(1).max(10000),snapshot_text:z.string().nullable()}).strict();
const event=z.object({id:uuid,sequence:z.string().regex(/^[1-9][0-9]{0,18}$/)}).strict();
const snapshot=z.object({sheetId:uuid,ownerId:uuid,vehicleId:uuid,revision:z.number().int(),
  status:z.literal('confirmed'),confirmation:z.object({by:uuid,at:z.string().datetime({offset:true}),note:z.string()}).passthrough(),observation:z.object({
    outcome:z.enum(['defects_recorded','no_defects_observed'])}).passthrough()}).passthrough();
const LIMIT=2000;
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');

async function source(q:Queryable,s:Scope,op:Operation){
  const historical=op==='receipt';
  const args=[s.organizationId,s.ownerId,s.vehicleId,s.sheetId,s.revision];
  // Historical receipts need only exact revision existence, never contents.
  const row=sheet.safeParse(await q.one(
    `select r.revision,
       case when not $6::boolean and octet_length(r.snapshot::text)<=262144
         then r.snapshot::text else null end as snapshot_text
       from fleet_defect_sheets d join fleet_defect_sheet_revisions r
         on r.sheet_id=d.id and r.owner_id=d.owner_id and r.vehicle_id=d.vehicle_id
       where d.organization_id=$1 and d.owner_id=$2 and d.vehicle_id=$3 and d.id=$4 and r.revision=$5
         and ($6::boolean or not exists(select 1 from fleet_defect_sheet_revisions n
           where n.sheet_id=d.id and n.revision>r.revision))`,[...args,historical]));
  if(!row.success||row.data.revision!==s.revision)return null;
  let revisionDigest:string|null=null;
  if(!historical){
    if(row.data.snapshot_text===null||Buffer.byteLength(row.data.snapshot_text,'utf8')>262144)return null;
    let decoded:unknown;
    try{decoded=JSON.parse(row.data.snapshot_text);}catch{return null;}
    const v=snapshot.safeParse(decoded);
    if(!v.success||v.data.sheetId!==s.sheetId||v.data.ownerId!==s.ownerId||
      v.data.vehicleId!==s.vehicleId||v.data.revision!==s.revision)return null;
    revisionDigest=digest(row.data.snapshot_text);
  }else if(row.data.snapshot_text!==null)return null;
  // Only immutable event IDs and exact bigint sequences; do not read payloads.
  // Scope and actor filtering happen in SQL; overflow is unavailable, not partial.
  const rows=await q.query(
    `select id,sequence::text as sequence from fleet_defect_part_evidence
       where organization_id=$1 and owner_id=$2 and vehicle_id=$3 and sheet_id=$4 and revision=$5
         and ($6::uuid is null or actor_id=$6)
       order by sequence limit $7`,[...args,historical?s.actorId:null,LIMIT+1]);
  if(rows.length>LIMIT)return null;
  const ids=new Set<string>(),keys:Array<[string,string]>=[];let last=0n;
  for(const raw of rows){
    const v=event.safeParse(raw);if(!v.success||ids.has(v.data.id))return null;
    const seq=BigInt(v.data.sequence);
    if(seq<=last||seq>9223372036854775807n)return null;
    ids.add(v.data.id);last=seq;keys.push([v.data.id,v.data.sequence]);
  }
  return digest(['defect-parts-source-v1',args,historical?s.actorId:null,revisionDigest,keys]);
}

// No implicit ACL. Compose an independent canonical policy with local
// revision and evidence versions before passing it to K.
export class FleetDefectPartsSourceVersion implements Policy{
  constructor(private readonly policy:Policy){}
  async check(q:Queryable,s:Scope,sessionHash:string,op:Operation){
    if(!/^[a-f0-9]{64}$/.test(sessionHash)||!['read','append','receipt'].includes(op))return null;
    const first=permission.safeParse(await this.policy.check(q,s,sessionHash,op));
    if(!first.success||op==='append'&&!first.data.canRequestReview)return null;
    const before=await source(q,s,op);if(before===null)return null;
    const second=permission.safeParse(await this.policy.check(q,s,sessionHash,op));
    if(!second.success||second.data.version!==first.data.version||
      second.data.canRequestReview!==first.data.canRequestReview)return null;
    const after=await source(q,s,op);if(after===null||after!==before)return null;
    return {version:digest(['defect-parts-policy-source-v1',op,second.data.version,after]),
      canRequestReview:second.data.canRequestReview};
  }
  evidence(s:Scope,bearer:string){return this.policy.evidence(s,bearer);}
  canonicalDemand(q:Queryable,s:Scope){return this.policy.canonicalDemand(q,s);}
}
