import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {techBaseDirectoryForRoles} from '../src/domain/techbase.ts';
import {techBaseReaderDirectory} from '../src/domain/techBaseReaderDirectory.ts';

test('exact reader card identity is unchanged; old source rows become filter metadata only',()=>{
  for(const audience of ['driver','master'] as const){
    const original=techBaseDirectoryForRoles(['master'],audience);
    const reader=techBaseReaderDirectory(['master'],audience);
    assert.deepEqual(reader.map(d=>d.id),original.map(d=>d.id));
    const exact=(docs:readonly object[])=>docs.flatMap(d=>'illustratedRef' in d&&d.illustratedRef?[d.illustratedRef]:[]);
    assert.deepEqual(exact(reader),exact(original));
    assert.ok(original.some(d=>d.url?.startsWith('https://')));
    assert.ok(reader.some(d=>'catalogOnly' in d&&d.catalogOnly&&d.models.length>0));
    for(const d of reader){
      assert.ok(!('url' in d));assert.equal(d.audience,audience);
      if('catalogOnly' in d)assert.ok(!d.source&&!d.warning&&!('illustratedRef' in d));
    }
  }
});
test('HTTP directory serves role-safe internal cards without external URL, keeps vehicle/lookup scope',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const client=await t.login('+79997623307','client'),master=await t.login('+79997623308','master');
    const page='/api/techbase?audience=';
    assert.equal((await t.api('GET',page+'driver')).status,401);
    assert.equal((await t.api('GET',page+'master',undefined,client.token)).status,403);
    for(const [audience,token] of [['driver',client.token],['master',master.token]]){
      const response=await t.api('GET',page+audience,undefined,token);
      assert.equal(response.status,200);
      assert.doesNotMatch(JSON.stringify(response.body),/https?:\/\/|"url":/i);
      assert.deepEqual(response.body.documents,JSON.parse(JSON.stringify(techBaseReaderDirectory([audience==='driver'?'client':'master'],audience))));
    }
    const card=await t.api('GET','/api/techbase/materials/maz-5440-s-battery-pair/r1?audience=master',undefined,master.token);
    assert.equal(card.status,200);assert.equal(card.body.version,'r1');assert.ok(card.body.illustratedMaterial.notes);
  }finally{await t.close();}
});
