import {z} from 'zod';

const opaqueId=z.string().uuid().refine(v=>v===v.toLowerCase());
const bucket=z.union([z.literal('direct'),z.literal('unknown'),opaqueId]);
const metrics=['visits','registrations','submittedOrders','paidOrders'] as const;
const metric=z.enum(metrics);
type Metric=z.infer<typeof metric>;
const event=z.object({bucket,metric,eventId:opaqueId,subjectId:opaqueId.nullable()}).strict();
const complete=z.object({bucket,metric}).strict();
const inputSchema=z.object({
  campaignIds:z.array(opaqueId).max(10000),
  events:z.array(event).max(100000),
  complete:z.array(complete).max(40008),
}).strict();
type Counts=Record<Metric,number|null>;
type CountRow=Counts & {bucket:string};
const empty=():Counts=>({visits:null,registrations:null,submittedOrders:null,paidOrders:null});
const key=(b:string,m:Metric)=>JSON.stringify([b,m]);
type Cell={events:number;subjects:Set<string>;missingSubject:boolean};

/**
 * Internal helper for a trusted adapter supplying one canonical report snapshot.
 * Event IDs identify the same canonical event within a metric across all buckets;
 * subject IDs represent independently established distinct subjects, not event IDs.
 * The adapter is responsible for approved attribution, consent, bot/test exclusion,
 * period membership, stable ID namespaces and proof of completeness. A partial
 * page must never be declared complete. No collection or attribution happens here.
 * No raw event or subject identifier is returned. Incomplete cells remain null.
 */
export function aggregateAdvertisingCountEvidence(input:unknown):{
  counts:CountRow[];distinctSubjects:CountRow[];
}{
  const parsed=inputSchema.safeParse(input);
  if(!parsed.success)throw Error('Invalid advertising count evidence');
  const {campaignIds,events,complete}=parsed.data;
  const allowed=new Set<string>(['direct','unknown',...campaignIds]);
  if(allowed.size!==campaignIds.length+2)throw Error('Duplicate advertising campaign registry');
  const cells=new Map<string,Cell>();
  const completeKeys=new Set<string>();
  const seen=new Map<string,{bucket:string;subjectId:string|null}>();
  const observedBuckets=new Set<string>();
  for(const v of complete){
    const k=key(v.bucket,v.metric);
    if(!allowed.has(v.bucket)||completeKeys.has(k))throw Error('Invalid advertising completeness');
    completeKeys.add(k);observedBuckets.add(v.bucket);
  }
  for(const v of events){
    if(!allowed.has(v.bucket))throw Error('Unregistered advertising event bucket');
    const identity=JSON.stringify([v.metric,v.eventId]);
    const prior=seen.get(identity);
    if(prior){
      if(prior.bucket!==v.bucket||prior.subjectId!==v.subjectId)
        throw Error('Conflicting advertising event evidence');
      continue;
    }
    seen.set(identity,{bucket:v.bucket,subjectId:v.subjectId});
    observedBuckets.add(v.bucket);
    const k=key(v.bucket,v.metric);
    let cell=cells.get(k);
    if(!cell){cell={events:0,subjects:new Set(),missingSubject:false};cells.set(k,cell);}
    cell.events++;
    if(v.subjectId===null)cell.missingSubject=true;
    else cell.subjects.add(v.subjectId);
  }
  const counts:CountRow[]=[],distinctSubjects:CountRow[]=[];
  for(const bucket of [...observedBuckets].sort()){
    const n=empty(),s=empty();
    for(const m of metrics){
      const k=key(bucket,m);
      if(!completeKeys.has(k))continue;
      const cell=cells.get(k);
      n[m]=cell?.events??0;
      s[m]=cell?.missingSubject?null:(cell?.subjects.size??0);
    }
    counts.push({bucket,...n});distinctSubjects.push({bucket,...s});
  }
  return {counts,distinctSubjects};
}
