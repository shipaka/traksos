import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {SettingsService} from '../src/services/settings.ts';
import {OffersService} from '../src/services/offers.ts';
import type {Notifier} from '../src/services/notify.ts';
import {defaultSettings} from '../src/domain/defaults.ts';
import {contractEconomyAnnex} from '../src/domain/economicsGuide.ts';
import {auditEconomicEdition,ECONOMICS_MARKER} from '../src/domain/offerEconomicsAudit.ts';

test('audit uses one read-only transaction and ignores stale settings cache',async()=>{
  const statements:string[]=[];
  let fee=5, inside=false;
  const at=new Date('2026-12-01T10:00:00Z');
  const cfg=structuredClone(defaultSettings);
  const oldBody='Terms'+ECONOMICS_MARKER+contractEconomyAnnex(cfg,'client',at);
  const q={
    async query(sql:string){
      statements.push(sql);
      if(sql==='select key, value from settings') return [{key:'fees',value:{clientFeePct:fee}}];
      assert.equal(sql,'set transaction isolation level repeatable read, read only');
      assert.ok(inside);
      return [];
    },
    async one(sql:string,params:unknown[]){
      assert.ok(inside);
      statements.push(sql);
      assert.equal((params[1] as Date).getTime(),at.getTime());
      return params[0]==='client'&&sql.includes('effective_at <=')?{version:'1.0',body:oldBody,effective_at:at}:null;
    },
  } as unknown as Queryable;
  const db={
    driver:'pg',query:q.query,one:q.one,
    async tx<T>(fn:(q:Queryable)=>Promise<T>){
      inside=true;
      try{return await fn(q);}finally{inside=false;}
    },
  } as unknown as Db;
  const settings=new SettingsService(db);
  assert.equal((await settings.all()).fees.clientFeePct,5);
  fee=4;statements.length=0;
  let clockReads=0;
  const service=new OffersService(db,{} as Notifier,()=>{clockReads++;return at;},settings);
  const rows=await service.economicsAudit();
  assert.equal(statements[0],'set transaction isolation level repeatable read, read only');
  assert.equal(statements[1],'select key, value from settings');
  assert.equal(statements.length,10);
  assert.equal(clockReads,1);
  assert.equal(rows.length,4);
  assert.equal(rows[0].status,'different');
  assert.ok(rows.every(r=>r.consistency==='repeatable_read'));
});
test('audit clock makes temporary fee expiration deterministic',()=>{
  const cfg=structuredClone(defaultSettings);
  cfg.fees.freeUntil='2026-12-01';
  const before=new Date('2026-12-01T20:00:00Z'),after=new Date('2026-12-01T22:00:00Z');
  const offer={version:'1',body:'Terms'+ECONOMICS_MARKER+contractEconomyAnnex(cfg,'performer',before)};
  assert.equal(auditEconomicEdition(cfg,'performer',offer,before).status,'matching');
  assert.equal(auditEconomicEdition(cfg,'performer',offer,after).status,'different');
});
