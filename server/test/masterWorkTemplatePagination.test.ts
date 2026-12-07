import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {MasterWorkTemplates} from '../src/services/masterWorkTemplates.ts';

test('template archive and revision history paginate without gaps or cross-account exposure',{timeout:120000},async()=>{
  const t=await setup();
  try{
    const m=await t.login('+79996674501','master');
    const n=await t.login('+79996674502','master');
    const actor=(id:string):AuthUser=>({id,roles:['master'],status:'active',phone:'',name:null,owner_id:null});
    const a=actor(m.id),b=actor(n.id),s=new MasterWorkTemplates(t.db);
    const draft=(title:string)=>({title,unit:'работа',quantityMilli:1000,referenceUnitPriceKopecks:null});
    const keys=Array.from({length:51},()=>randomUUID()).sort();
    for(let i=0;i<keys.length;i++){
      await s.create(a,keys[i]!,draft('Архив '+i));
      await s.archive(a,keys[i]!,1);
    }
    await s.create(b,keys[0]!,draft('Другой мастер'));
    await s.archive(b,keys[0]!,1);
    const active=randomUUID();
    await s.create(a,active,draft('Активный шаблон'));
    const page=await s.archived(a);
    assert.deepEqual(page.items.map(x=>x.templateId),keys.slice(0,50));
    assert.ok(page.items.every(x=>x.archived&&x.revision===2));
    assert.equal(page.nextAfter,keys[49]);
    const tail=await s.archived(a,page.nextAfter!);
    assert.deepEqual(tail.items.map(x=>x.templateId),keys.slice(50));
    assert.equal(tail.nextAfter,null);
    assert.deepEqual((await s.archived(b)).items.map(x=>x.title),['Другой мастер']);
    assert.deepEqual((await s.list(a)).map(x=>x.templateId),[active]);
    for(let revision=1;revision<=50;revision++){
      await s.revise(a,active,revision,{...draft('Активный шаблон'),quantityMilli:1000+revision});
    }
    const history=await s.history(a,active);
    assert.deepEqual(history.items.map(x=>x.revision),Array.from({length:50},(_,i)=>51-i));
    assert.equal(history.nextBefore,2);
    const old=await s.history(a,active,history.nextBefore!);
    assert.deepEqual(old.items.map(x=>x.revision),[1]);
    assert.equal(old.nextBefore,null);
    await assert.rejects(s.history(b,active),{status:404});
  }finally{await t.close();}
});

test('active template capacity serializes concurrent creates and allows exact retry and archive recovery',{timeout:120000},async()=>{
  const t=await setup();
  try{
    const m=await t.login('+79996674503','master');
    const a:AuthUser={id:m.id,roles:['master'],status:'active',phone:'',name:null,owner_id:null};
    const s=new MasterWorkTemplates(t.db);
    const draft=(i:number)=>({title:'Работа '+i,unit:'работа',quantityMilli:1000,referenceUnitPriceKopecks:null});
    const first=randomUUID();
    await s.create(a,first,draft(0));
    for(let i=1;i<99;i++)await s.create(a,randomUUID(),draft(i));
    const contenders=[{id:randomUUID(),d:draft(99)},{id:randomUUID(),d:draft(100)}];
    const results=await Promise.allSettled(contenders.map(x=>s.create(a,x.id,x.d)));
    assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(results.filter(x=>x.status==='rejected'&&x.reason?.status===409).length,1);
    assert.equal((await s.list(a)).length,100);
    const winner=contenders[results.findIndex(x=>x.status==='fulfilled')]!;
    const loser=contenders[results.findIndex(x=>x.status==='rejected')]!;
    assert.equal((await s.create(a,winner.id,winner.d)).replayed,true);
    await assert.rejects(s.create(a,loser.id,loser.d),{status:409});
    await s.archive(a,first,1);
    assert.equal((await s.create(a,loser.id,loser.d)).replayed,false);
    assert.equal((await s.list(a)).length,100);
    assert.equal((await s.archived(a)).items[0]?.templateId,first);
  }finally{await t.close();}
});
