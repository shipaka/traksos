import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {AdvertisingChannelReport} from '../src/services/advertisingChannelReport.ts';
import {composeAdvertisingChannelSource,type AdvertisingSourceReaders} from '../src/services/advertisingChannelSource.ts';

const id='3b241101-e2bb-4255-8caf-4136c566a962';
const unused='8a241101-e2bb-4255-8caf-4136c566a962';
const foreign='9a241101-e2bb-4255-8caf-4136c566a962';
const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['admin'],status:'active',owner_id:null});
const now=()=>new Date('2026-12-01T09:00:00Z');
const input={week:'2026-11-23'};
const readers:AdvertisingSourceReaders={
  registry:async(_q,s)=>({...s,campaignIds:[id,unused]}),
  visits:async(_q,s)=>({...s,rows:[{bucket:id,visits:12},{bucket:'direct',visits:0}]}),
  business:async(_q,s)=>({...s,rows:[{bucket:id,registrations:2,submittedOrders:1,paidOrders:1}]}),
  commission:async(_q,s)=>({...s,rows:[{bucket:id,netCommissionKopecks:'-100'},{bucket:'unknown',netCommissionKopecks:'200'}]}),
  spend:async(_q,s)=>({...s,rows:[{bucket:id,adCostKopecks:'400'}]}),
};

test('composition passes one read-only snapshot to every reader and preserves missing vs zero',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const seen:string[]=[];
    const connections:unknown[]=[];
    const scopes:unknown[]=[];
    const wrap=(name:keyof AdvertisingSourceReaders):AdvertisingSourceReaders[typeof name]=>async(q,s)=>{
      seen.push(name);connections.push(q);scopes.push(s);
      assert.equal((await q.one<{transaction_read_only:string}>('show transaction_read_only'))?.transaction_read_only,'on');
      return readers[name](q,s);
    };
    const source=composeAdvertisingChannelSource({
      registry:wrap('registry'),visits:wrap('visits'),business:wrap('business'),
      commission:wrap('commission'),spend:wrap('spend'),
    });
    const report=new AdvertisingChannelReport(t.db,source,'fixture-v1',now);
    const result=await report.read(actor(admin.id),input);
    assert.deepEqual(seen,['registry','visits','business','commission','spend']);
    assert.equal(new Set(connections).size,1);
    assert.equal(new Set(scopes).size,1);
    assert.deepEqual(result.rows,[
      {bucket:id,visits:12,registrations:2,submittedOrders:1,paidOrders:1,
        netCommissionKopecks:'-100',adCostKopecks:'400',netCommissionToAdSpend:'-0.2500'},
      {bucket:'direct',visits:0,registrations:null,submittedOrders:null,paidOrders:null,
        netCommissionKopecks:null,adCostKopecks:null,netCommissionToAdSpend:null},
      {bucket:'unknown',visits:null,registrations:null,submittedOrders:null,paidOrders:null,
        netCommissionKopecks:'200',adCostKopecks:null,netCommissionToAdSpend:null},
    ]);
    assert.equal(result.rows.some(r=>r.bucket===unused),false);
  }finally{await t.close();}
});

test('bad scope, duplicate or foreign buckets, unsafe extra fields and invalid amounts fail closed',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const cases:Partial<AdvertisingSourceReaders>[]=[
      {registry:async(_q,s)=>({...s,campaignIds:[id,id]})},
      {visits:async(_q,s)=>({...s,from:'2026-11-16',rows:[]})},
      {business:async(_q,s)=>({...s,policyId:'other',rows:[]})},
      {spend:async(_q,s)=>({...s,currency:'USD',rows:[]})},
      {visits:async(_q,s)=>({...s,rows:[{bucket:id,visits:1},{bucket:id,visits:2}]})},
      {visits:async(_q,s)=>({...s,rows:[{bucket:foreign,visits:1}]})},
      {visits:async(_q,s)=>({...s,rows:[{bucket:id,visits:1,contact:'private@example.invalid'}]})},
      {commission:async(_q,s)=>({...s,rows:[{bucket:id,netCommissionKopecks:100}]})},
      {spend:async(_q,s)=>({...s,rows:[{bucket:id,adCostKopecks:'-1'}]})},
    ];
    for(const overrides of cases){
      const report=new AdvertisingChannelReport(t.db,composeAdvertisingChannelSource({...readers,...overrides}),'fixture-v1',now);
      await assert.rejects(report.read(actor(admin.id),input),/Invalid advertising|Duplicate advertising/);
    }
  }finally{await t.close();}
});
