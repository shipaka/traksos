// Operator-only import from a verified statement. Never accept browser payloads.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {z} from 'zod';
import {createDb,type Db} from '../db/index.ts';

const common={
  channel:z.literal('business_account'),
  statementEntry:z.string().trim().min(4).max(200),
  amountKopecks:z.number().int().positive().safe(),
  settledAt:z.string().datetime({offset:true}),
};
const rows=z.array(z.discriminatedUnion('type',[
  z.object({...common,type:z.literal('station'),centerId:z.string().uuid(),
    eventReference:z.string().trim().min(4).max(200),direction:z.enum(['receipt','refund'])}).strict(),
  z.object({...common,type:z.literal('fleet'),invoiceNumber:z.string().min(1).max(100),
    payerInn:z.string().regex(/^(?:\d{10}|\d{12})$/),direction:z.literal('receipt')}).strict(),
])).min(1).max(1000);

export async function matchStatement(db:Db,input:unknown,apply=false){
  const entries=rows.parse(input);
  return db.tx(async q=>{
    let added=0,existing=0;
    for(const [index,row] of entries.entries()){
      const mismatch=()=>new Error('Не удалось однозначно сверить строку № '+(index+1));
      const settled=new Date(row.settledAt);
      if(!Number.isFinite(settled.getTime())||settled.getTime()>Date.now())throw mismatch();
      const matches=row.type==='station'?
        await q.query<{id:string}>(`select e.id::text as id from service_payment_events e
          join service_bookings b on b.id=e.booking_id
          where b.center_id=$1 and e.reference=$2 and e.amount=$3 and e.kind=$4
          and e.method='invoice' and e.confirmed_by is not null and b.invoiced_at is not null
          for share of e,b`,[row.centerId,row.eventReference,row.amountKopecks,row.direction]):
        await q.query<{id:string}>(`select p.id from payments p join tochka_invoice_documents d
          on d.payment_id=p.id and p.order_id=d.order_id and d.total_kopecks=p.total
          where p.method='invoice' and p.status='captured' and d.status='issued'
          and d.bank_document_id is not null and d.invoice_number=$1 and d.buyer_inn=$2
          and d.buyer_snapshot->'buyer'->>'taxCode'=$2 and p.total=$3
          for share of d,p`,[row.invoiceNumber,row.payerInn,row.amountKopecks]);
      if(matches.length!==1)throw mismatch();
      const args=[row.statementEntry,row.type==='fleet'?matches[0].id:null,
        row.type==='station'?matches[0].id:null,row.amountKopecks,row.direction,settled];
      const wrote=await q.one(`insert into accounting_statement_matches
        (statement_entry,payment_id,station_event_id,amount_kopecks,direction,settled_at)
        values ($1,$2,$3,$4,$5,$6) on conflict do nothing returning statement_entry`,args);
      if(wrote)added++;
      else{
        const same=await q.one(`select 1 from accounting_statement_matches where statement_entry=$1
          and payment_id is not distinct from $2 and station_event_id is not distinct from $3
          and amount_kopecks=$4 and direction=$5 and settled_at=$6 and reversed_at is null`,args);
        if(!same)throw mismatch();
        existing++;
      }
    }
    const result={added,existing,applied:apply};
    if(!apply)throw new Preview(result);
    return result;
  }).catch((e:unknown)=>{if(e instanceof Preview)return e.result;throw e});
}
class Preview extends Error{
  result:{added:number;existing:number;applied:boolean};
  constructor(result:{added:number;existing:number;applied:boolean}){super('preview');this.result=result}
}
async function run(){
  const [file,flag,...rest]=process.argv.slice(2);
  if(!file||!process.env.DATABASE_URL||rest.length||(flag&&flag!=='--apply'))throw Error('Проверьте параметры');
  const data=JSON.parse(await readFile(file,'utf8'));
  const db=await createDb(process.env.DATABASE_URL);
  try{console.log(await matchStatement(db,data,flag==='--apply'))}finally{await db.close()}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  run().catch((e:unknown)=>{
    console.error(e instanceof Error&&e.message.startsWith('Не удалось однозначно')?e.message:'Ошибка сверки. Проверьте параметры, формат и доступ к базе.');
    process.exitCode=1;
  });
