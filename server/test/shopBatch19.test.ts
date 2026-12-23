import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {archivePage,archiveSeed} from '../src/services/shopArchive.ts';
import {ShopService} from '../src/services/shop.ts';
import {createOriginalLookup} from '../src/services/shopOriginals.ts';

test('truck sections preserve exact keys and request prices only for the current slice',async()=>{
  for(const [brand,n] of [['DAF','0072251'],['Iveco','1060811']]){
    const page=archivePage('brakes',brand,0,10000);
    assert.ok(page.total>3000);
    const part=page.rows.find(p=>p.brand===brand&&p.article===n);
    assert.ok(part);
    assert.deepEqual(archivePage('brakes',n,0,24).rows.filter(p=>p.brand===brand),[part]);
    assert.ok(!archivePage('fuel',n,0,24).rows.some(p=>p.brand===brand));
    const calls:string[]=[];
    const lookup=createOriginalLookup({
      search:async article=>{calls.push(article);return [{brand,article,partId:'1',description:null}]},
      withCrosses:async()=>[{brand,article:n,partId:'1',name:'Деталь',cost:10000},
        {brand:'DT',article:'TEST-0',partId:'2',name:'Без цены',cost:0}]
    });
    const result=await lookup([archiveSeed(part)]);
    assert.deepEqual(calls,[n]);
    assert.deepEqual(result.quotes.map(p=>[p.article,p.price]),[[n,12000]]);
  }
});

test('general series links do not approve OE numbers for a garage vehicle',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'), client=await t.login('+79997111124','client');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const calls:string[]=[];
    const shop=new ShopService(t.db,null!,t.app.settings,createOriginalLookup({
      search:async n=>{calls.push(n);return []},withCrosses:async()=>[]
    }));
    for(const [brand,model,category,n] of [['Mercedes-Benz','ACTROS','air','0004301215'],
      ['Renault','MIDLUM','brakes','5001863904'],['Scania','4-SERIES','air','1382866']]){
      assert.ok(archivePage(category,brand+' '+model,0,500).rows.some(p=>p.brand===brand&&p.article===n));
      const {id}=ok(await t.api('POST','/api/vehicles',{brand,model,year:2010},client.token));
      const result=await shop.search('',category,0,24,{},false,true,{kind:'vehicle',id});
      assert.deepEqual(result.quotes,[]);
      assert.deepEqual(calls,[]);
    }
  }finally{await t.close();}
});
