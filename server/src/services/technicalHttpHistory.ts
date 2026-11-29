// #336: trusted internal closed-bucket history; no HTTP endpoint or automatic writer.
import type { Db } from '../db/index.ts';
import type { ClosedHttpBatch, ClosedHttpBucket } from './technicalHttpMetrics.ts';
const safe=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validateBucket(b:ClosedHttpBucket,bounds:number){
  if(![b.index,b.completed,b.serverErrors,b.abandoned,b.invalid].every(safe)||
     b.serverErrors>b.completed||!Array.isArray(b.histogram)||b.histogram.length!==bounds+1||
     !b.histogram.every(safe)||b.histogram.reduce((sum,n)=>sum+n,0)!==b.completed)
    throw new RangeError('invalid HTTP bucket');
}
function validate(batch:ClosedHttpBatch){
  const bounds=batch.durationBoundsMs;
  if(!uuid.test(batch.epochId)||!safe(batch.bucketMs)||batch.bucketMs===0||
    !Array.isArray(bounds)||bounds.length<1||bounds.length>100||
    bounds.some((n,i)=>!Number.isFinite(n)||n<=0||(i>0&&n<=bounds[i-1]!))||
    !safe(batch.firstRetainedIndex)||!safe(batch.nextIndex)||batch.nextIndex<batch.firstRetainedIndex||
    batch.buckets.length!==batch.nextIndex-batch.firstRetainedIndex||batch.buckets.length>120)
    throw new RangeError('invalid HTTP batch');
  batch.buckets.forEach((b,i)=>{
    validateBucket(b,bounds.length);
    if(b.index!==batch.firstRetainedIndex+i)throw new RangeError('noncontiguous HTTP batch');
  });
}
function payload(b:ClosedHttpBucket){
  return {completed:b.completed,serverErrors:b.serverErrors,abandoned:b.abandoned,invalid:b.invalid,histogram:b.histogram};
}
export class TechnicalHttpHistory {
  constructor(private readonly db:Db){}
  async record(batch:ClosedHttpBatch){
    const b=structuredClone(batch);
    validate(b);
    return this.db.tx(async q=>{
      await q.query(`INSERT INTO technical_http_epoch(epoch_id,bucket_ms,duration_bounds)
        VALUES($1,$2,$3::jsonb) ON CONFLICT DO NOTHING`,[b.epochId,b.bucketMs,JSON.stringify(b.durationBoundsMs)]);
      const config=await q.one(`SELECT epoch_id FROM technical_http_epoch
        WHERE epoch_id=$1 AND bucket_ms=$2 AND duration_bounds=$3::jsonb FOR SHARE`,
        [b.epochId,b.bucketMs,JSON.stringify(b.durationBoundsMs)]);
      if(!config)throw new Error('conflicting HTTP epoch configuration');
      let inserted=0,duplicates=0;
      for(const bucket of b.buckets){
        const args=[b.epochId,bucket.index,JSON.stringify(payload(bucket))];
        const added=await q.one(`INSERT INTO technical_http_bucket(epoch_id,bucket_index,payload)
          VALUES($1,$2,$3::jsonb) ON CONFLICT DO NOTHING RETURNING bucket_index`,args);
        if(added){inserted++;continue;}
        const existing=await q.one(`SELECT bucket_index FROM technical_http_bucket
          WHERE epoch_id=$1 AND bucket_index=$2 AND payload=$3::jsonb FOR SHARE`,args);
        if(!existing)throw new Error('conflicting HTTP bucket');
        duplicates++;
      }
      return {inserted,duplicates};
    });
  }
  // Missing row is unknown, not zero. Closed bucket index has no wall-clock meaning.
  async read(epochId:string,fromIndex:number,count:number){
    if(!uuid.test(epochId)||!safe(fromIndex)||!safe(count)||count<1||count>120||!safe(fromIndex+count))
      throw new RangeError('invalid HTTP history range');
    return this.db.tx(async q=>{
      const config=await q.one<{bucket_ms:string;duration_bounds:number[]}>(
        'SELECT bucket_ms,duration_bounds FROM technical_http_epoch WHERE epoch_id=$1 FOR SHARE',[epochId]);
      const rows=config?await q.query<{bucket_index:string;payload:Omit<ClosedHttpBucket,'index'>;stored_at:Date}>(
        `SELECT bucket_index,payload,stored_at FROM technical_http_bucket
         WHERE epoch_id=$1 AND bucket_index >= $2 AND bucket_index < $3 ORDER BY bucket_index`,
        [epochId,fromIndex,fromIndex+count]):[];
      const byIndex=new Map(rows.map(r=>[Number(r.bucket_index),r]));
      return {epochId,bucketMs:config?Number(config.bucket_ms):null,durationBoundsMs:config?.duration_bounds??null,
        buckets:Array.from({length:count},(_,i)=>{
          const index=fromIndex+i,r=byIndex.get(index);
          return {index,observation:r?{...r.payload,storedAt:r.stored_at}:null};
        })};
    });
  }
}
