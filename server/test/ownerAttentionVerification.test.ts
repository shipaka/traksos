import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readOwnerOperationalSources,readOwnerDisputes} from '../src/services/ownerAttentionDisputes.ts';

test('owner queue joins real submitted performer verification and disputes without document or contact data',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const master=await t.login('+79995550101','master');
    const other=await t.login('+79995550102','master');
    for(const u of [master,other])ok(await t.api('PUT','/api/performer/profile',{kind:'master',name:'Fixture private name',specialties:['electric']},u.token));
    await t.db.query("update performer_profiles set verification='pending',submitted_at=now()-interval '1 minute' where user_id=$1",[master.id]);
    await t.db.query("update performer_profiles set verification='pending',submitted_at=null where user_id=$1",[other.id]);
    const dispute=await t.db.one<{id:string}>("insert into mod_cases(kind,title,priority) values ('dispute','private dispute',1) returning id");
    const out=await readOwnerOperationalSources(t.db,actor);
    assert.equal(out.complete,false);
    assert.deepEqual(out.sources.find(s=>s.source==='partner_verification')?.observed,{open:1,deferred:0,overdue:0});
    assert.deepEqual(out.items.map(x=>[x.source,x.id]),[['disputes',dispute!.id],['partner_verification',master.id]]);
    assert.ok(out.items.every(x=>x.updatedAt===out.asOf&&x.dueAt===null));
    assert.equal(JSON.stringify(out).includes('Fixture private name'),false);
    assert.equal(JSON.stringify(out).includes('private dispute'),false);
    assert.equal(JSON.stringify(out).includes('+79995550101'),false);
    const onlyDisputes=await readOwnerDisputes(t.db,actor);
    assert.equal(onlyDisputes.sources.find(s=>s.source==='partner_verification')?.coverage,'unavailable');
    await t.db.query("update performer_profiles set verification='approved' where user_id=$1",[master.id]);
    const next=await readOwnerOperationalSources(t.db,actor);
    assert.deepEqual(next.sources.find(s=>s.source==='partner_verification')?.observed,{open:0,deferred:0,overdue:0});
    await t.db.query("update users set status='blocked' where id=$1",[actor.id]);
    await assert.rejects(()=>readOwnerOperationalSources(t.db,actor),{status:403});
  }finally{await t.close();}
});
