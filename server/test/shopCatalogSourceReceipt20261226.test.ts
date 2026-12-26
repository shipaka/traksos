import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {ShopCatalogService,type CatalogBatchInput,type CatalogEntryInput} from '../src/services/shopCatalog.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import type {SettingsService} from '../src/services/settings.ts';

const admin:AuthUser={id:'00000000-0000-4000-8000-000000000001',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
const base:CatalogEntryInput={brand:'Synthetic',article:'SYN123456',name:'Synthetic truck filter',category:'filtration'};
const second={...base,article:'SYN123457'};
const batch=(rows:CatalogEntryInput[]=[base,second],sourceNote='Synthetic receipt source A',dryRun=false):CatalogBatchInput=>
  ({rows,sourceNote,dryRun,rightsConfirmed:true});
type Entry={id:string;brand_key:string;article_key:string;number_key:string;source_note:string;reviewed:boolean;fields:unknown[]};
type Receipt={count:number;newRows:number;sourceNote:string;receiptVersion?:number;batchDigestSha256?:string;entryIds?:string[];rightsConfirmed?:boolean};

// Synthetic transaction adapter checks query intent and simulates atomic commit;
// it never starts PostgreSQL or contacts any external service.
function fixture(){
  let entries:Entry[]=[], audits:Receipt[]=[];
  let seq=0, failAt:'entry'|'membership'|'audit'|null=null, inactive=false;
  let txCount=0;
  const db={tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>{
    txCount++;
    const working=structuredClone(entries),log=structuredClone(audits);
    let locked=false;
    const q={
      one:async(sql:string)=>{assert.match(sql,/from users.*for share/);return inactive?null:{id:admin.id};},
      query:async(sql:string,params:unknown[]=[])=>{
        if(sql.includes('pg_advisory_xact_lock')){locked=true;return [];}
        if(sql.includes('select brand_key, article_key')){
          return working.filter(r=>params.some((p,i)=>i%2===0&&p===r.brand_key&&params[i+1]===r.number_key));
        }
        if(sql.includes('insert into shop_catalog_entries')){
          assert.ok(locked);if(failAt==='entry')throw Error('synthetic entry failure');
          const [brand,article,bk,ak,name,category,terms,source]=params.map(x=>x as string);
          const fields=[brand,article,name,category,terms,source];
          const old=working.find(r=>r.brand_key===bk&&r.article_key===ak);
          if(old){if(JSON.stringify(old.fields)!==JSON.stringify(fields))Object.assign(old,{fields,source_note:source,reviewed:false});}
          else working.push({id:`00000000-0000-4000-8000-${String(++seq).padStart(12,'0')}`,
            brand_key:bk,article_key:ak,number_key:ak.replace(/[^A-Z0-9]/gi,''),source_note:source,reviewed:false,fields});
          return [];
        }
        if(sql.includes('select id from shop_catalog_entries')){
          assert.ok(locked);assert.match(sql,/\(brand_key, article_key\) in \(values/);assert.match(sql,/order by id/);
          const found=working.filter(r=>params.some((p,i)=>i%2===0&&p===r.brand_key&&params[i+1]===r.article_key));
          return (failAt==='membership'?found.slice(1):found).map(r=>({id:r.id})).sort((a,b)=>a.id.localeCompare(b.id));
        }
        if(sql.includes('insert into audit_log')){
          assert.ok(locked);assert.deepEqual(params.slice(0,3),[admin.id,'shop.catalog_import',null]);
          if(failAt==='audit')throw Error('synthetic audit failure');log.push(params[3] as Receipt);return [];
        }
        throw Error('unhandled synthetic SQL');
      },
    } as unknown as Queryable;
    const result=await fn(q);
    entries=working;audits=log;
    return result;
  }} as unknown as Db;
  const service=new ShopCatalogService(db,{get:async()=>({enabled:true})} as unknown as SettingsService);
  return {service,entries:()=>entries,audits:()=>audits,txCount:()=>txCount,fail:(at:typeof failAt)=>{failAt=at;},
    inactive:()=>{inactive=true;}};
}

test('new private import receipt links exactly its IDs and canonical digest, no raw row body',async()=>{
  const f=fixture();
  const result=await f.service.importBatch(admin,batch([second,base]));
  assert.deepEqual(result,{dryRun:false,processed:2,newRows:2,existingRows:0,published:0});
  const [receipt]=f.audits();
  assert.deepEqual(receipt.entryIds,f.entries().map(r=>r.id).sort());
  assert.equal(receipt.receiptVersion,1);assert.equal(receipt.rightsConfirmed,true);
  const expected=createHash('sha256').update(JSON.stringify(['shop.catalog.import.v1','Synthetic receipt source A',
    [base,second].map(r=>[r.brand,r.article,r.name,r.category,null])])).digest('hex');
  assert.equal(receipt.batchDigestSha256,expected);
  assert.ok(!JSON.stringify(receipt).includes(base.article));assert.ok(!JSON.stringify(receipt).includes(base.name));
  assert.equal(result.published,0);assert.ok(f.entries().every(r=>!r.reviewed));
});
test('idempotent repeat retains prior receipt, exact IDs, same digest and review',async()=>{
  const f=fixture();await f.service.importBatch(admin,batch());
  f.entries()[0].reviewed=true;const original=structuredClone(f.audits()[0]);
  const result=await f.service.importBatch(admin,batch([second,{...base,name:'  Synthetic   truck filter '}],' Synthetic receipt source A '));
  assert.equal(result.newRows,0);assert.equal(f.audits().length,2);
  assert.deepEqual(f.audits()[0],original);assert.equal(f.audits()[1].batchDigestSha256,original.batchDigestSha256);
  assert.deepEqual(f.audits()[1].entryIds,original.entryIds);assert.equal(f.entries()[0].reviewed,true);
});
test('changed source/content on overlapping batch preserves old membership receipt, new digest, revokes review as before',async()=>{
  const f=fixture();await f.service.importBatch(admin,batch());
  f.entries()[0].reviewed=true;const original=structuredClone(f.audits()[0]);
  await f.service.importBatch(admin,batch([{...base,name:'Synthetic updated truck filter'}],'Synthetic receipt source B'));
  assert.deepEqual(f.audits()[0],original);assert.deepEqual(f.audits()[1].entryIds,[f.entries()[0].id]);
  assert.notEqual(f.audits()[1].batchDigestSha256,original.batchDigestSha256);
  assert.equal(f.entries()[0].source_note,'Synthetic receipt source B');assert.equal(f.entries()[0].reviewed,false);
});
test('dry-run, no rights and inactive/non-admin produce no receipts',async()=>{
  const f=fixture();const preview=await f.service.importBatch(admin,batch([base],'Synthetic preview',true));
  assert.equal(preview.dryRun,true);assert.equal(f.audits().length,0);assert.equal(f.entries().length,0);
  await assert.rejects(f.service.importBatch(admin,{...batch(),rightsConfirmed:false}),{code:'rights_not_confirmed'});
  await assert.rejects(f.service.importBatch({...admin,roles:['client']},batch()),{code:'forbidden'});
  f.inactive();await assert.rejects(f.service.importBatch(admin,batch()),{code:'forbidden'});
  assert.equal(f.audits().length,0);assert.equal(f.entries().length,0);
});
test('entry, membership, and audit failures roll back receipt and row changes',async()=>{
  const f=fixture();await f.service.importBatch(admin,batch());
  const before=structuredClone(f.entries()),history=structuredClone(f.audits());
  for(const kind of ['entry','membership','audit'] as const){
    f.fail(kind);await assert.rejects(f.service.importBatch(admin,batch([{...base,name:'Synthetic updated truck filter'}],'Synthetic failed source')));
    assert.deepEqual(f.entries(),before);assert.deepEqual(f.audits(),history);
  }
});
test('max 200 exact IDs fit bounded audit record; 201 rejected before transaction',async()=>{
  const f=fixture();const rows=Array.from({length:200},(_,i)=>({...base,article:`SYN${String(200000+i)}`}));
  await f.service.importBatch(admin,batch(rows,'S'.repeat(300)));
  const receipt=f.audits()[0];assert.equal(receipt.entryIds?.length,200);assert.equal(new Set(receipt.entryIds).size,200);
  assert.ok(Buffer.byteLength(JSON.stringify(receipt))<9000);const n=f.txCount();
  await assert.rejects(f.service.importBatch(admin,batch([...rows,{...base,article:'SYN999999'}])),{code:'batch_size'});
  assert.equal(f.txCount(),n);assert.equal(f.audits().length,1);
});
