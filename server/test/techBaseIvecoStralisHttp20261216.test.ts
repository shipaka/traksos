import test from 'node:test';
import assert from 'node:assert/strict';

const ids=['st14a','st14b','st14c','st40','bc','ffc','rfc','trailer-sockets'].map(key=>'iveco-stralis-euro6-'+key).sort();
const base='/api/techbase';
const path=(id:string,version:string,audience:string)=>base+'/materials/'+id+'/'+version+'?audience='+audience;
const noSourceLinks=(value:unknown)=>assert.doesNotMatch(JSON.stringify(value),/https?:\/\//i);

test('Stralis Euro VI: authenticated directory and exact material API keep revision and role boundaries',async()=>{
  // The shared setup resets public. Never ask it to open a fallback, remote
  // or user database: exactly the disposable localhost PostgreSQL CI service.
  assert.ok(process.env.TEST_DATABASE_URL==='postgres://postgres@127.0.0.1:5432/traksos_test','Explicit disposable shard DB required');
  assert.ok(process.env.NODE_ENV===undefined||process.env.NODE_ENV==='test','Test environment only');
  assert.ok(process.env.SANDBOX_INSTANCE===undefined||process.env.SANDBOX_INSTANCE==='false','Isolated application only');
  assert.ok(!process.env.PGOPTIONS&&!process.env.PGHOSTADDR&&!process.env.PGSERVICE&&!process.env.PGSERVICEFILE,'No PostgreSQL overrides');
  const {setup}=await import('./helpers.ts');
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
    const read=(url:string,token?:string)=>t.api('GET',url,undefined,token);
    const masterList=await read(base+'?audience=master',master.token);
    assert.equal(masterList.status,200);
    assert.ok(Array.isArray(masterList.body.documents));
    const cards=masterList.body.documents.filter((row:{id:string})=>row.id.startsWith('iveco-stralis-euro6-'));
    assert.deepEqual(cards.map((row:{id:string})=>row.id).sort(),ids);
    const clientList=await read(base+'?audience=driver',client.token);
    assert.equal(clientList.status,200);
    assert.ok(Array.isArray(clientList.body.documents));
    assert.equal(clientList.body.documents.some((row:{id:string})=>ids.includes(row.id)),false);
    assert.equal((await read(base+'?audience=master',client.token)).status,403);
    for(const row of cards){
      assert.equal(row.source,'Документация производителя');
      assert.deepEqual(row.illustratedRef,{id:row.id,version:'r1'});
      assert.equal(row.illustratedMaterial,undefined);
      noSourceLinks(row);
      const full=await read(path(row.id,'r1','master'),master.token);
      assert.equal(full.status,200,row.id);
      assert.equal(full.body.id,row.id);
      assert.equal(full.body.version,'r1');
      assert.equal(full.body.vehicleMake,'Iveco');
      assert.deepEqual(full.body.models,['Stralis Euro VI']);
      assert.equal(full.body.modelYearFrom,2012);
      assert.match(full.body.warning,/Один год не подтверждает/);
      assert.equal(full.body.illustratedMaterial.status,'approved');
      assert.equal(full.body.illustratedMaterial.placementSketch,row.id);
      assert.equal(full.body.illustratedMaterial.path.length,3);
      assert.ok(full.body.illustratedMaterial.path.every((label:unknown)=>typeof label==='string'&&label.length>0&&label.length<=38));
      noSourceLinks(full.body);
      assert.equal((await read(path(row.id,'r2','master'),master.token)).status,404);
      assert.equal((await read(path(row.id,'r1','master'),client.token)).status,403);
      assert.equal((await read(path(row.id,'r1','driver'),client.token)).status,404);
      assert.equal((await read('/api/public/techbase/materials/'+row.id+'/r1')).status,404,'master approval is not public publication');
    }
    assert.equal((await read(path(ids[0],'r1','master'))).status,401);
  }finally{await t.close();}
});
