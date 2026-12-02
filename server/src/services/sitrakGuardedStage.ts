import type { Db, Queryable } from '../db/index.ts';
import { stageIntake, type IntakeRow } from '../domain/sharedDtcIntake.ts';
import { preflightSitrakEdition, type PreparedPackage } from '../domain/sitrakCombinedPreflight.ts';
import { readSitrakInventoryFromQueryable } from './sitrakDtcInventorySnapshot.ts';

type Expected={baseline:readonly IntakeRow[];additional:readonly IntakeRow[]};
export type ReviewedBinding={packageSetSha256:string;expectedDigest:string;inventoryRevision:string};

export function assertReviewedBinding(report:ReturnType<typeof preflightSitrakEdition>,binding:ReviewedBinding){
  if(!/^[a-f0-9]{64}$/.test(binding.packageSetSha256)||!/^[a-f0-9]{64}$/.test(binding.expectedDigest)||
    !/^sitrak-inventory-v1:[a-f0-9]{64}$/.test(binding.inventoryRevision))throw Error('Invalid reviewed binding');
  if(report.packageSetSha256!==binding.packageSetSha256||report.expectedDigest!==binding.expectedDigest||
    report.inventoryRevision!==binding.inventoryRevision)throw Error('Reviewed binding changed; obtain new report');
  if(report.overlapRows!==0)throw Error('Catalogue overlaps require independent resolution');
}

// Only stageIntake uses this facade. Its inner tx joins the already open transaction;
// it cannot acquire a second connection, commit, close the pool or run exec.
function scopedDb(q:Queryable):Db{
  return {driver:'pg',query:q.query.bind(q),one:q.one.bind(q),
    tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q),
    exec:async()=>{throw Error('Scoped exec forbidden');},
    close:async()=>{throw Error('Scoped close forbidden');}};
}

// Unmounted candidate implementation for a disposable database / future reviewed operator path.
// The digest is a stale-input fence, NOT identity, permission or proof of OEM correctness.
// Caller must supply independently regenerated expectation and authenticated external approval.
export async function guardedStageSitrak(db:Db,packages:readonly PreparedPackage[],expected:Expected,binding:ReviewedBinding){
  if(db.driver!=='pg')throw Error('PostgreSQL required');
  const input=packages.map(p=>({lane:p.lane,raw:p.raw}));
  const frozen=structuredClone(expected),approval={...binding};
  const offline=preflightSitrakEdition(input,frozen,null);
  if(offline.packageSetSha256!==approval.packageSetSha256||offline.expectedDigest!==approval.expectedDigest)
    throw Error('Reviewed package set changed');
  return db.tx(async q=>{
    await q.query('set transaction isolation level read committed');
    await q.query("set local lock_timeout = '3s'");
    await q.query("set local statement_timeout = '15s'");
    // Maintenance-window candidate: serialize against ordinary INSERT/UPDATE/DELETE,
    // including existing import/review paths which do not use an advisory lock.
    await q.query('lock table diagnostic_code_candidates, diagnostic_codes in share row exclusive mode');
    const before=await readSitrakInventoryFromQueryable(q);
    const current=preflightSitrakEdition(input,frozen,before);
    assertReviewedBinding(current,approval);
    if(before.staging.length+current.totalRows>100000)throw Error('Post-stage inventory would exceed bound');
    let inserted=0;
    const scoped=scopedDb(q);
    for(const p of input){
      const result=await stageIntake(scoped,p.raw);
      if(result.alreadyPresent!==0||result.inserted!==result.received||result.duplicateRows!==0||
        result.conflictingIdentities.length!==0)throw Error('Unexpected intake result; roll back');
      inserted+=result.inserted;
    }
    const after=await readSitrakInventoryFromQueryable(q);
    const verified=preflightSitrakEdition(input,frozen,after);
    if(inserted!==current.totalRows||after.staging.length!==before.staging.length+inserted||
      JSON.stringify(after.canonical)!==JSON.stringify(before.canonical)||
      verified.overlapRows!==inserted||verified.overlaps.some(x=>!x.sameId||x.rejectedSameId||x.competing||x.matchingOther||x.exactCanonical||x.legacyCanonical))
      throw Error('Post-stage invariant failed; roll back');
    const previous=new Map(before.staging.map(x=>[x.id,JSON.stringify(x)]));
    for(const row of after.staging){
      const old=previous.get(row.id);
      if(old!==undefined){if(old!==JSON.stringify(row))throw Error('Existing candidate changed; roll back');previous.delete(row.id);}
      else if(row.review_state!=='pending')throw Error('New candidate must remain pending');
    }
    if(previous.size)throw Error('Existing candidate missing; roll back');
    return {inserted,inventoryRevision:after.revision,reviewState:'pending' as const,published:false as const};
  });
}
