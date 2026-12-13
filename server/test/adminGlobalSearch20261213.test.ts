import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';

test('admin search uses stable pages and confines a vehicle plate to matching vehicles',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const customer=await t.login('+79997008002','client');
    const q=(phrase:string,query='',token=admin.token)=>t.api('GET','/api/admin/search?q='+encodeURIComponent(phrase)+query,undefined,token);
    const group='УчебнаяКомпанияПятьдесятОдин';
    await t.db.query(`insert into users(phone,name,company_name,created_at)
      select '+7903555'||lpad(n::text,4,'0'), 'Учебный контроль '||n, $1,
        timestamp with time zone '2026-12-01 09:00:00+00'+(n||' minutes')::interval from generate_series(1,51) n`,[group]);
    const first=await q(group),second=await q(group,'&offset=50'),removed=await q(group,'&offset=100');
    assert.equal(first.status,200);
    assert.deepEqual([first.body.users.length,first.body.usersTotal,first.body.offset,first.body.pageSize],[50,51,0,50]);
    assert.deepEqual(second.body.users.map((r:{name:string})=>r.name),['Учебный контроль 1']);
    assert.equal(second.body.usersTotal,51);
    assert.deepEqual([removed.body.users.length,removed.body.usersTotal],[0,51]);
    assert.equal((await q(group,'&offset=-1')).status,400);
    assert.equal((await q(group,'&offset=50',customer.token)).status,403);
    const plate='А123ВС178';
    const owner=await t.db.one<{id:string}>("insert into users(phone,name) values('+79037770001','Учебный владелец тягача') returning id");
    const decoy=await t.db.one<{id:string}>("insert into users(phone,name) values('+79031231788','А123ВС178 Учебный посторонний') returning id");
    await t.db.query("insert into vehicles(owner_id,brand,plate) values($1,'Scania',$2)",[owner!.id,plate]);
    assert.deepEqual((await q(plate)).body.users.map((r:{id:string})=>r.id),[owner!.id]);
    assert.deepEqual((await q('а123 вс 178')).body.users.map((r:{id:string})=>r.id),[owner!.id]);
    assert.deepEqual((await q('Б123ВХ178')).body.users,[]);
    assert.deepEqual((await q('+7 (903) 123-17-88')).body.users.map((r:{id:string})=>r.id),[decoy!.id]);
  }finally{await t.close();}
});
