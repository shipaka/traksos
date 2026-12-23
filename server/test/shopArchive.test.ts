import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {archivePage} from '../src/services/shopArchive.ts';
import {ShopService} from '../src/services/shop.ts';
import {createOriginalLookup} from '../src/services/shopOriginals.ts';

test('shop index preserves zeros and skips navigation and VIN',()=>{
  assert.equal(archivePage('all','',0,24).total,0);
  assert.equal(archivePage('brakes','TEST1234567890123',0,24).total,0);
  assert.ok(archivePage('all','0068852',0,24).rows.some(p=>p.brand==='DAF'&&p.article==='0068852'));
  assert.ok(archivePage('transmission','827601',0,24).rows.some(p=>p.brand==='Valeo'));
  assert.equal(archivePage('light','827601',0,24).rows.length,0);
  assert.ok(archivePage('trailer_brakes','',0,24).rows.every(p=>p.category==='trailer_brakes'));
});

test('vehicle approval is separate from public browsing, scoped to one garage record and invalidated by edits',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79997111124','client');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const create=async()=>ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX',year:2013},client.token));
    const vehicle=await create(),other=await create();
    await t.db.query('update vehicles set vin=$1 where id=$2',['TEST1234567890123',vehicle.id]);
    const path='/api/admin/shop/archive';
    const body={action:'preview',vehicleId:vehicle.id,category:'brakes'};
    assert.equal((await t.api('POST',path,body,client.token)).status,403);
    const preview=ok(await t.api('POST',path,body,admin.token));
    assert.ok(preview.list.length>0);
    const article=preview.list[0].article;
    const calls:string[]=[];
    const lookup=createOriginalLookup({
      search:async n=>{calls.push(n);return [{brand:n==='827601'?'Valeo':'MAN',partId:'1',article:n,description:null}]},
      withCrosses:async()=>[{brand:'DT',article:'TEST-1',partId:'2',name:'Деталь',cost:120000}]
    });
    const shop=new ShopService(t.db,null!,t.app.settings,lookup);
    const search=(id:string)=>shop.search('','brakes',0,24,{},false,true,{kind:'vehicle',id});
    await shop.search('','all');await search(vehicle.id);
    assert.deepEqual(calls,[]);
    const mark={...body,action:'add',articles:[article],revision:preview.revision,evidence:'Учебный пример'};
    ok(await t.api('POST',path,mark,admin.token));
    assert.equal((await t.api('POST',path,mark,admin.token)).status,409);
    await t.db.query('update vehicles set model=model where id=$1',[vehicle.id]);
    await search(other.id);
    assert.deepEqual(calls,[]);
    const result=await search(vehicle.id);
    assert.deepEqual(calls,[article]);
    assert.equal(result.quotes?.[0]?.price,144000);
    assert.doesNotMatch(JSON.stringify(result),/TEST1234567890123|120000|Учебный пример/);
    await t.db.query("update vehicles set engine='different' where id=$1",[vehicle.id]);
    assert.equal((await search(vehicle.id)).quotes?.length,0);
    const general=await shop.search('827601','transmission');
    assert.equal(general.quotes?.[0]?.price,144000);
    assert.deepEqual(calls,[article,'827601']);
  }finally{await t.close();}
});

test('general catalog searches OE and translated aliases without crossing sections',()=>{
  const find=(section:string,query:string)=>archivePage(section,query,0,24).rows;
  assert.ok(find('light','1062547').some(p=>p.brand==='Volvo'&&p.name.includes('Корпус фары')));
  assert.ok(find('light','Scania корпус фары').some(p=>p.brand==='Scania'));
  const first=find('fasteners','болты');
  assert.ok(new Set(first.map(p=>p.brand)).size>=4);
  const keys=new Set(first.map(p=>p.brand+':'+p.article));
  assert.ok(archivePage('fasteners','болты',24,24).rows.every(p=>!keys.has(p.brand+':'+p.article)));
  assert.ok(find('fasteners','болты').some(p=>p.name.toLowerCase()==='bolt'));
  assert.ok(find('climate','радиатор печки').some(p=>p.name.toLowerCase()==='heater core'));
  assert.ok(find('bearings','игольчатый подшипник').length);
  assert.equal(find('fasteners','радиатор печки').length,0);
  assert.equal(find('climate','1062547').some(p=>p.brand==='Volvo'),false);
});
