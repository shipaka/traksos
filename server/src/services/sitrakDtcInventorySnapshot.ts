import { createHash } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import { preflightSitrakEdition, type PreparedPackage, type Inventory, type ExistingStaging, type ExistingCanonical } from '../domain/sitrakCombinedPreflight.ts';
import type { IntakeRow } from '../domain/sharedDtcIntake.ts';

const LIMIT=100_000;
const MAKE='SITRAK';
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
const canonicalKey=(r:ExistingCanonical)=>JSON.stringify([r.protocol,r.make,r.ecu,r.code]);
function field(value:unknown,label:string,max:number):string{
  if(typeof value!=='string'||!value.trim()||value.length>max||/[\u0000-\u001f\u007f]/.test(value))throw Error('Invalid inventory '+label);
  return value;
}
function stageRow(r:ExistingStaging):ExistingStaging{
  const id=field(r.id,'id',64);
  if(!/^[a-f0-9]{64}$/.test(id)||r.make!==MAKE||!['pending','accepted','rejected'].includes(r.review_state))throw Error('Invalid staging identity');
  return {id,protocol:field(r.protocol,'protocol',40),make:MAKE,ecu:field(r.ecu,'ecu',120),
    variant:field(r.variant,'variant',180),code:field(r.code,'code',120),
    description:field(r.description,'description',3000),review_state:r.review_state};
}
function canonicalRow(r:ExistingCanonical):ExistingCanonical{
  if(r.make!==MAKE)throw Error('Invalid canonical make');
  return {protocol:field(r.protocol,'protocol',40),make:MAKE,ecu:field(r.ecu,'ecu',1000),code:field(r.code,'code',120)};
}

// Only the existing candidate and canonical tables, no writable connection is opened here.
// Must be called through a genuine PostgreSQL Db; miniPg is deliberately not accepted.
export async function readSitrakDtcInventory(db:Db):Promise<Inventory>{
  if(db.driver!=='pg')throw Error('PostgreSQL required for consistent inventory');
  return db.tx(async q=>{
    // First statement in the transaction, before either SELECT. Both queries share a snapshot.
    await q.query('set transaction isolation level repeatable read, read only');
    await q.query("set local statement_timeout = '15s'");
    return readSitrakInventoryFromQueryable(q);
  });
}

// Caller must establish a coherent read-only snapshot or hold both write-excluding table locks.
export async function readSitrakInventoryFromQueryable(q:Queryable):Promise<Inventory>{
  const staged=await q.query<ExistingStaging>(
    'select id,protocol,make,ecu,variant,code,description,review_state from diagnostic_code_candidates where make=$1 order by id limit $2',
    [MAKE,LIMIT+1]);
  if(staged.length>LIMIT)throw Error('Staging snapshot exceeds bound; no partial inventory');
  const codes=await q.query<ExistingCanonical>(
    'select protocol,make,ecu,code from diagnostic_codes where make=$1 order by protocol,make,ecu,code limit $2',
    [MAKE,LIMIT+1]);
  if(codes.length>LIMIT)throw Error('Canonical snapshot exceeds bound; no partial inventory');
  const staging=staged.map(stageRow).sort((a,b)=>cmp(a.id,b.id));
  const canonical=codes.map(canonicalRow).sort((a,b)=>cmp(canonicalKey(a),canonicalKey(b)));
  if(new Set(staging.map(r=>r.id)).size!==staging.length||
     new Set(canonical.map(canonicalKey)).size!==canonical.length)throw Error('Duplicate inventory identity');
  // Bind exactly the projected fields used by the comparator, not unrelated catalogue metadata.
  const revision=createHash('sha256').update(JSON.stringify({schema:1,make:MAKE,staging,canonical}),'utf8').digest('hex');
  return {revision:'sitrak-inventory-v1:'+revision,staging,canonical};
}

export async function compareSitrakWithDatabase(db:Db,packages:readonly PreparedPackage[],
    expected:{baseline:readonly IntakeRow[];additional:readonly IntakeRow[]}){
  // Validate inputs before querying the database; never make a report from incomplete packages.
  const offline=preflightSitrakEdition(packages,expected,null);
  const inventory=await readSitrakDtcInventory(db);
  const compared=preflightSitrakEdition(packages,expected,inventory);
  if(offline.packageSetSha256!==compared.packageSetSha256||offline.expectedDigest!==compared.expectedDigest)
    throw Error('Inputs changed during snapshot comparison');
  return {...compared,inventoryStatus:'postgres_snapshot_not_write_authorization' as const,
    stagingCount:inventory.staging.length,canonicalCount:inventory.canonical.length};
}
