import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readOwnerDisputes} from '../src/services/ownerAttentionDisputes.ts';

test('live admin sees only open disputes, not private text, and no invented deadline',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79991112233');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const outsider=(await t.db.one<AuthUser>('select * from users where id=$1',[client.id]))!;
    const empty=await readOwnerDisputes(t.db,actor);
    assert.deepEqual(empty.sources[0].observed,{open:0,deferred:0,overdue:0});
    assert.equal(empty.complete,false);
    assert.equal(empty.sources[1].observed,null);
    const a=await t.db.one<{id:string}>("insert into mod_cases(kind,title,text,priority) values ('dispute','fixture','private-text',1) returning id");
    await t.db.query("insert into mod_cases(kind,title,priority) values ('appeal','excluded',2),('review','excluded',3)");
    const b=await t.db.one<{id:string}>("insert into mod_cases(kind,title,priority) values ('dispute','resolved fixture',2) returning id");
    await t.db.query("update mod_cases set status='resolved' where id=$1",[b!.id]);
    const out=await readOwnerDisputes(t.db,actor);
    assert.equal(out.sources[0].coverage,'complete');
    assert.deepEqual(out.items.map(x=>x.id),[a!.id]);
    assert.equal(out.items[0].priority,'high');
    assert.equal(out.items[0].dueAt,null);
    assert.equal(JSON.stringify(out).includes('private-text'),false);
    await assert.rejects(()=>readOwnerDisputes(t.db,outsider),{status:403});
    await t.db.query("update users set roles=array['moderator']::text[] where id=$1",[actor.id]);
    await assert.rejects(()=>readOwnerDisputes(t.db,actor),{status:403});
    await t.db.query("update users set roles=array['admin']::text[],admin_preview_until=now()-interval '1 minute' where id=$1",[actor.id]);
    await assert.rejects(()=>readOwnerDisputes(t.db,actor),{status:403});
  }finally{await t.close();}
});
test('more than 200 open disputes produces partial coverage, not an exact total',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    await t.db.query("insert into mod_cases(kind,title,priority) select 'dispute','fixture '||n,2 from generate_series(1,201) n");
    const out=await readOwnerDisputes(t.db,actor);
    assert.equal(out.sources[0].coverage,'partial');
    assert.equal(out.sources[0].observed?.open,200);
    assert.equal(out.items.length,200);
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from mod_cases where status='open'"))!.n,201);
  }finally{await t.close();}
});
