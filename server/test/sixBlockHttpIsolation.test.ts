import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {setup,ok} from './helpers.ts';

test('combined HTTP app keeps template drafts, finance, fleet and admin permissions independent',{timeout:60000},async()=>{
  const t=await setup();
  const {createApp}=await import('../src/app.ts');
  const flag='TRAKSOS_MASTER_WORK_TEMPLATES_ENABLED',old=process.env[flag];
  let server:http.Server|undefined;
  try{
    const admin=await t.login('+79990000001');
    const a=await t.login('+79996675101','master'),b=await t.login('+79996675102','master');
    const owner=await t.login('+79996675103'),other=await t.login('+79996675104');
    ok(await t.api('PUT','/api/performer/profile',{kind:'master',specialties:['electric']},a.token));
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
    await t.db.query("insert into ledger_entries(account,performer_id,kind,amount,created_at) values ('performer',$1,'earning',111,'2026-11-29T12:00:00Z'),('performer',$2,'earning',222,'2026-11-29T12:00:00Z')",[a.id,b.id]);
    const ledger=()=>t.db.query('select id,performer_id,kind,amount from ledger_entries order by id');
    const before=await ledger();
    process.env[flag]='true';
    const app=createApp({db:t.db,sms:t.sms,push:t.push,payments:t.payments,now:t.clock.now,
      technicalOverview:{maxAlertAgeMs:1000,alertLimit:10,activeProviderOperations:[]}});
    if(old===undefined)delete process.env[flag];else process.env[flag]=old;
    const s=http.createServer((req,res)=>void app.handle(req,res));
    server=s;
    await new Promise<void>(resolve=>s.listen(0,'127.0.0.1',resolve));
    const base='http://127.0.0.1:'+(s.address() as AddressInfo).port;
    async function api(method:string,path:string,token:string,body?:unknown){
      const r=await fetch(base+path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:body===undefined?undefined:JSON.stringify(body)});
      return {status:r.status,body:await r.json(),cache:r.headers.get('cache-control')};
    }
    const templates='/api/master/work-templates',finance='/api/performer/ledger/period?fromDate=2026-11-29&untilDate=2026-11-30';
    const fleet='/api/vehicles/'+car.id+'/maintenance-dates',overview='/api/admin/technical-overview';
    const key=randomUUID(),draft={title:'Synthetic repair draft',unit:'work',quantityMilli:1000,referenceUnitPriceKopecks:99999};
    const [created,date,report,health]=await Promise.all([
      api('POST',templates,a.token,{templateId:key,draft}),
      api('PUT',fleet,owner.token,{kind:'maintenance',dueOn:'2027-02-15',expectedRevisionId:null}),
      api('GET',finance,b.token),api('GET',overview,admin.token)]);
    assert.equal(ok(created).revision.templateId,key);
    assert.equal(ok(date).item.dueOn,'2027-02-15');
    assert.equal(ok(report).movements.earnings,'222');
    assert.equal(health.status,200);
    assert.deepEqual(ok(await api('GET',templates,b.token)),[]);
    assert.equal((await api('GET',templates+'/'+key+'/history',b.token)).status,404);
    assert.equal((await api('GET',templates,owner.token)).status,403);
    assert.equal((await api('GET',templates,admin.token)).status,403);
    assert.equal((await api('GET',overview,a.token)).status,403);
    assert.equal((await api('GET',finance,owner.token)).status,403);
    assert.equal((await api('GET',fleet,other.token)).status,404);
    assert.equal(ok(await api('GET',fleet,owner.token)).items[0].id,date.body.item.id);
    const own=await api('GET',finance,a.token);
    assert.equal(ok(own).movements.earnings,'111');
    assert.equal(own.cache,'no-store');
    assert.equal((await api('GET',templates,a.token)).cache,'no-store');
    assert.deepEqual(await ledger(),before);
  }finally{
    if(old===undefined)delete process.env[flag];else process.env[flag]=old;
    if(server?.listening){const s=server;await new Promise<void>(resolve=>s.close(()=>resolve()));}
    await t.close();
  }
});
