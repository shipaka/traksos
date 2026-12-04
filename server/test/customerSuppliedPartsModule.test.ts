import assert from 'node:assert/strict';
import test from 'node:test';
import type {Db} from '../src/db/index.ts';
import {approvedCustomerPartsRelease,checkCustomerPartsCatalog,inspectCustomerPartsCatalog,type CustomerPartsReleaseEvidence} from '../src/services/customerSuppliedPartsReadiness.ts';
import {prepareCustomerSuppliedPartsModule} from '../src/services/customerSuppliedPartsModule.ts';
import {classifyCustomerPartsIngress,guardCustomerPartsIngress} from '../src/http/customerSuppliedPartsIngress.ts';
const id='00000000-0000-4000-8000-000000000001';
const base='/api/orders/'+id+'/customer-parts';
const evidence:CustomerPartsReleaseEvidence={primaryDeployment:true,approvedBuild:true,schemaAndPrivilegesReviewed:true,
  authorityWritersReviewed:true,privacyRetentionReviewed:true,ingressLimitsInstalled:true,workerIsolationVerified:true,
  keyCustodyVerified:true,browserAndroidAccepted:true,ciGreen:true};
const failDb={driver:'pg',async tx(){throw Error('must not access DB');}} as unknown as Db;
const headers={authorization:'Bearer '+'a'.repeat(43),'content-type':'application/json'};

test('every release prerequisite is independently mandatory',()=>{
  assert.equal(approvedCustomerPartsRelease(evidence),true);
  assert.equal(approvedCustomerPartsRelease(null),false);
  for(const key of Object.keys(evidence) as (keyof CustomerPartsReleaseEvidence)[]){
    assert.equal(approvedCustomerPartsRelease({...evidence,[key]:false}),false,key);
  }
});
test('sandbox and missing approval stop module before database and runtime',async()=>{
  const base={db:failDb,auth:{async authenticate(){return null;}},interpreter:'bad',keyringSecret:'bad'};
  assert.equal(await prepareCustomerSuppliedPartsModule({...base,sandbox:true,evidence:()=>evidence}),null);
  assert.equal(await prepareCustomerSuppliedPartsModule({...base,sandbox:false,evidence:()=>null}),null);
});
test('missing catalog or failed database preflight does not create module',async()=>{
  assert.equal(checkCustomerPartsCatalog([],[],[]),false);
  assert.equal(await inspectCustomerPartsCatalog(failDb),false);
  assert.equal(await prepareCustomerSuppliedPartsModule({db:failDb,auth:{async authenticate(){return null;}},
    sandbox:false,evidence:()=>evidence,interpreter:'bad',keyringSecret:'bad'}),null);
});
test('exact canonical paths and limits for all five ingress lanes',()=>{
  const cases=[['GET',base,'read',0],['POST',base,'write',100000],['GET',base+'/capability','capability',0],
    ['POST',base+'/photos','photo_upload',950000],['GET',base+'/photos/'+id+'/'+id,'photo_read',0]] as const;
  for(const [method,path,lane,bodyLimit] of cases){
    assert.deepEqual(classifyCustomerPartsIngress(method,path),{orderId:id,lane,bodyLimit});
  }
  assert.equal(classifyCustomerPartsIngress('DELETE',base),null);
  assert.equal(classifyCustomerPartsIngress('GET',base+'/photos'),null);
});
test('unrelated route untouched, noncanonical parts path and disabled gate rejected',async()=>{
  let calls=0;
  const gate={enabled:()=>true,async admitBeforeBody(){calls++;return true;}};
  assert.equal(await guardCustomerPartsIngress('GET','/api/orders/'+id,headers,gate),null);
  await assert.rejects(guardCustomerPartsIngress('POST','/api/orders/not-a-uuid/customer-parts',headers,gate));
  await assert.rejects(guardCustomerPartsIngress('POST',base,headers,{...gate,enabled:()=>false}));
  assert.equal(calls,0);
});
test('before-body gate rejects missing bearer, excess body, media and unexpected GET body',async()=>{
  let calls=0;
  const gate={enabled:()=>true,async admitBeforeBody(){calls++;return true;}};
  await assert.rejects(guardCustomerPartsIngress('POST',base,{},gate));
  await assert.rejects(guardCustomerPartsIngress('POST',base,{...headers,'content-length':'100001'},gate));
  await assert.rejects(guardCustomerPartsIngress('POST',base,{...headers,'content-type':'text/plain'},gate));
  await assert.rejects(guardCustomerPartsIngress('GET',base,{...headers,'transfer-encoding':'chunked'},gate));
  assert.equal(calls,0);
});
test('global admission runs before body reading and checks gate again',async()=>{
  const deny={enabled:()=>true,async admitBeforeBody(){return false;}};
  await assert.rejects(guardCustomerPartsIngress('POST',base,headers,deny));
  let ready=true;
  const revoke={enabled:()=>ready,async admitBeforeBody(){ready=false;return true;}};
  await assert.rejects(guardCustomerPartsIngress('POST',base,headers,revoke));
  const allow={enabled:()=>true,async admitBeforeBody(){return true;}};
  assert.equal((await guardCustomerPartsIngress('POST',base,headers,allow))?.bodyLimit,100000);
});
