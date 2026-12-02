import type {Db} from '../db/index.ts';

type RetentionOptions={
  enabled:boolean;
  environment:'production'|'sandbox'|'unknown';
  retentionDays:number;
  batchSize:number;
};
type RetentionResult={status:'disabled'|'invalid_configuration'|'busy'|'completed';removed:number|null};

// Internal maintenance only. No default retention policy, timer, or HTTP route.
// Keep at least the maximum 30-day reporting window plus one full day.
export async function pruneRegionalSupplyHistory(db:Db,options:RetentionOptions):Promise<RetentionResult>{
  if(options.enabled!==true||options.environment!=='production'||db.driver!=='pg')
    return {status:'disabled',removed:null};
  const days=options.retentionDays,batch=options.batchSize;
  if(!Number.isSafeInteger(days)||days<31||days>3650||
     !Number.isSafeInteger(batch)||batch<1||batch>1000)
    return {status:'invalid_configuration',removed:null};
  return db.tx(async q=>{
    // Cooperative single maintenance worker across instances. No blocking
    // on another cleanup; normal observation writes remain independent.
    const lock=await q.one<{locked:boolean}>(
      "select pg_try_advisory_xact_lock(hashtextextended('regional-supply-retention-v1',0)) as locked");
    if(!lock?.locked)return {status:'busy',removed:null};
    const result=await q.one<{removed:number}>(`
      with candidates as (
        select scope_hash,bucket_start from regional_point_supply_history
        where bucket_start < statement_timestamp()-($1::int * interval '24 hours')
          and bucket_start+cadence_seconds*interval '1 second'
            <= statement_timestamp()-($1::int * interval '24 hours')
        order by bucket_start,scope_hash
        limit $2::int for update skip locked
      ), removed as (
        delete from regional_point_supply_history h using candidates c
        where h.scope_hash=c.scope_hash and h.bucket_start=c.bucket_start
        returning 1
      )
      select count(*)::int as removed from removed
    `,[days,batch]);
    if(!result||!Number.isSafeInteger(result.removed)||result.removed<0||result.removed>batch)
      throw Error('Invalid regional history cleanup result');
    // A full batch does not establish that further expired rows exist, and
    // a partial batch does not establish that locked rows are absent.
    return {status:'completed',removed:result.removed};
  });
}
