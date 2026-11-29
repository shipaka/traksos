import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';

test('master template integration is opt-in and isolated on actual authenticated HTTP',{timeout:60000},async()=>{
  const flag='TRAKSOS_MASTER_WORK_TEMPLATES_ENABLED',old=process.env[flag];
  const path='/api/master/work-templates';
  let t:Awaited<ReturnType<typeof setup>>|undefined;
  try{
    delete process.env[flag];
    t=await setup();
    let a=await t.login('+79996674421','master');
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',specialties:['electric']},a.token));
    assert.equal(ok(await t.api('GET','/api/me',undefined,a.token)).masterWorkTemplatesEnabled,undefined);
    assert.equal((await t.api('GET',path,undefined,a.token)).status,404);
    await t.close();t=undefined;
    process.env[flag]='true';
    t=await setup();
    a=await t.login('+79996674421','master');
    const b=await t.login('+79996674422','master'),client=await t.login('+79996674423');
    const admin=await t.login('+79990000001');
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',specialties:['electric']},a.token));
    assert.equal(ok(await t.api('GET','/api/me',undefined,a.token)).masterWorkTemplatesEnabled,true);
    assert.equal(ok(await t.api('PATCH','/api/me',{name:'Synthetic master'},a.token)).masterWorkTemplatesEnabled,true);
    assert.equal(ok(await t.api('GET','/api/me',undefined,client.token)).masterWorkTemplatesEnabled,undefined);
    assert.equal((await t.api('GET',path)).status,401);
    assert.equal((await t.api('GET',path,undefined,client.token)).status,403);
    assert.equal((await t.api('GET',path,undefined,admin.token)).status,403);
    const key=randomUUID(),draft={title:'Синтетическая работа',unit:'работа',quantityMilli:1000};
    const created=ok(await t.api('POST',path,{templateId:key,draft},a.token));
    assert.equal(created.revision.templateId,key);
    assert.equal(ok(await t.api('POST',path,{templateId:key,draft},a.token)).replayed,true);
    assert.deepEqual(ok(await t.api('GET',path,undefined,b.token)),[]);
    assert.equal((await t.api('GET',path+'/'+key+'/history',undefined,b.token)).status,404);
    const response=await fetch(t.base+path,{headers:{authorization:'Bearer '+a.token}});
    assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
    await response.json();
    ok(await t.api('POST',path+'/'+key+'/archive',{expectedRevision:1},a.token));
    assert.equal(ok(await t.api('GET',path+'/archive',undefined,a.token)).items[0].templateId,key);
    await t.db.query('update users set delete_requested_at=now() where id=$1',[a.id]);
    assert.equal(ok(await t.api('GET','/api/me',undefined,a.token)).masterWorkTemplatesEnabled,undefined);
    assert.equal((await t.api('GET',path,undefined,a.token)).status,403);
  }finally{
    if(old===undefined)delete process.env[flag];else process.env[flag]=old;
    if(t)await t.close();
  }
});
