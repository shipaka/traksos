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
    await t.db.query('update vehicles set vin=$1 where id=$2',['TEST1234567890124',other.id]);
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
    const denied=await t.api('POST',path,mark,admin.token);
    assert.equal(denied.status,400);assert.equal(denied.body.error,'vin_sheet_required');
    assert.deepEqual(ok(await t.api('POST',path,body,admin.token)).current,[]);
    const sheet=[article];
    const manual=ok(await t.api('POST',path,{...body,sheet},admin.token));
    assert.equal((await t.api('POST',path,{...mark,sheet},admin.token)).status,409,'model-only preview cannot be reused for a different sheet');
    const approved={...mark,sheet,revision:manual.revision};
    ok(await t.api('POST',path,approved,admin.token));
    assert.equal((await t.api('POST',path,approved,admin.token)).status,409);
    assert.deepEqual(ok(await t.api('POST',path,{...body,vehicleId:other.id},admin.token)).current,[]);
    await t.db.query('update vehicles set model=model where id=$1',[vehicle.id]);
    await search(other.id);
    assert.deepEqual(calls,[]);
    const result=await search(vehicle.id);
    assert.deepEqual(calls,[article]);
    assert.deepEqual(result.quotes,[],'unreviewed cross quote is not a VIN-scoped product');
    assert.doesNotMatch(JSON.stringify(result),/TEST1234567890123|120000|Учебный пример/);
    await t.db.query("update vehicles set engine='different' where id=$1",[vehicle.id]);
    assert.equal((await search(vehicle.id)).quotes?.length,0);
    assert.equal((await search(vehicle.id)).total,0);
    const fresh=ok(await t.api('POST',path,{...body,sheet},admin.token));
    await t.db.query('update vehicles set vin=$1 where id=$2',['TEST1234567890125',vehicle.id]);
    assert.equal((await t.api('POST',path,{...approved,revision:fresh.revision},admin.token)).status,409,'VIN changes invalidate prior review');
    assert.deepEqual(ok(await t.api('POST',path,{...body,sheet},admin.token)).current,[]);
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

test('VIN sheet enforces reviewed subset, production dates and leading zeros',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79997111124','client');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'19.293',year:1995},client.token));
    await t.db.query('update vehicles set vin=$1,engine=$2 where id=$3',['TEST1234567890123','D 2865',vehicle.id]);
    const body={action:'preview',vehicleId:vehicle.id,category:'filtration',sheet:['51.05504-0096','51055040096','000001']};
    const run=(b:object)=>t.api('POST','/api/admin/shop/archive',b,admin.token);
    const p=ok(await run(body));
    assert.deepEqual(p.missing,['000001']);
    assert.equal(p.list.length,1);
    assert.equal(p.list[0].rank,3);
    const mark={...body,action:'add',articles:['51055040096'],revision:p.revision,evidence:'Учебный пример'};
    assert.equal((await run({...mark,sheet:['000001']})).status,409);
    assert.equal((await run({...mark,articles:['000001']})).status,400);
    assert.equal((await run({...body,sheet:Array(101).fill('000001')})).status,400);
    ok(await run(mark));
    await t.db.query('update vehicles set year=1996 where id=$1',[vehicle.id]);
    const edge=ok(await run(body));
    assert.equal(edge.current.length,0);
    assert.match(edge.list[0].details[0],/месяц/);
    await t.db.query('update vehicles set year=2000 where id=$1',[vehicle.id]);
    const late=ok(await run(body));
    assert.equal(late.list[0].rank,-1);
    assert.equal((await run({...mark,revision:late.revision})).status,400);
    assert.deepEqual(ok(await run(body)).current,[]);
  }finally{await t.close();}
});

test('model search matches spelling variants without mixing item keys or pages',()=>{
  const page=(query:string,offset=0)=>archivePage('all',query,offset,24);
  const a=page('фонарь Volvo FH12');
  assert.ok(a.total>0);
  assert.deepEqual(a,page('Вольво FH 12 фонарь'));
  assert.notDeepEqual(a,page('Volvo FH16 фонарь'));
  assert.deepEqual(page('DAF XF105'),page('Даф XF 105'));
  assert.ok(page('Скания 4 серия').total>0);
  const bolts=page('болты МАН TGX').rows;
  assert.ok(bolts.some(p=>p.category==='wheels'&&p.brand==='MAN'));
  assert.ok(bolts.some(p=>p.category==='fasteners'&&p.brand==='ERQO'));
  const fasteners=archivePage('fasteners','болты МАН TGX',0,24);
  assert.ok(fasteners.total>0&&fasteners.rows.every(p=>p.category==='fasteners'));
  const keys=(offset:number)=>page('MAN TGX',offset).rows.map(p=>[p.brand,p.article,p.category].join(':'));
  assert.equal(new Set([...keys(0),...keys(24)]).size,48);
  assert.equal(page('Volvo FH12 TEST1234567890123').total,0);
  assert.equal(archivePage('light','MAN TGX болты',0,24).total,0);
});

test('FH12 card only reviews FH 12 numbers and scoped model queries never expand to general search',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79997111124','client');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const v=ok(await t.api('POST','/api/vehicles',{brand:'Вольво',model:'FH12',year:1999},client.token));
    await t.db.query('update vehicles set vin=$1 where id=$2',['TEST1234567890123',v.id]);
    const preview={action:'preview',vehicleId:v.id,category:'light',sheet:['8191739','21214524','1623726']};
    const run=(b:object)=>t.api('POST','/api/admin/shop/archive',b,admin.token);
    const p=ok(await run(preview));
    assert.deepEqual(p.missing,['21214524']);
    assert.ok(p.list.some((x:any)=>x.article==='8191739'));
    const calls:string[]=[];
    const shop=new ShopService(t.db,null!,t.app.settings,createOriginalLookup({
      search:async n=>{calls.push(n);return []},withCrosses:async()=>[]
    }));
    const search=(q:string)=>shop.search(q,'light',0,24,{},false,true,{kind:'vehicle',id:v.id});
    await search('Volvo FH 12');
    assert.deepEqual(calls,[]);
    const mark={...preview,action:'add',revision:p.revision,evidence:'Учебный пример'};
    assert.equal((await run({...mark,articles:['21214524']})).status,400);
    ok(await run({...mark,articles:['8191739','1623726']}));
    await search('Volvo FH16');
    assert.deepEqual(calls,[]);
    await search('фонарь Вольво FH12');
    assert.deepEqual(calls,['1623726']);
    await search('Volvo FH 12');
    assert.deepEqual(calls,['1623726','8191739']);
  }finally{await t.close();}
});

test('batch 18 routes explicit model records to the right section, retaining zeros',()=>{
  const cases=[
    ['air','DAF XF105 картридж','DAF','1891431'],
    ['filtration','Volvo FH12 топливный фильтр','Volvo','8193841'],
    ['bearings','0653262','DAF','0653262'],
    ['filtration','Isuzu BE20','Isuzu','5132400230'],
    ['filtration','Foton OLN 3500','Foton','15514352'],
  ];
  for(const [section,q,make,article] of cases){
    assert.ok(archivePage(section,q,0,24).rows.some(p=>p.brand===make&&p.article===article),q);
    assert.ok(!archivePage('cabin',article,0,24).rows.some(p=>p.brand===make&&p.article===article));
  }
});

test('batch 18 needs per-card confirmation before requesting the new DAF number',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79997111124','client');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const create=async(model:string)=>ok(await t.api('POST','/api/vehicles',{brand:'DAF',model,year:2011},client.token));
    const truck=await create('XF 105'),second=await create('XF105'),other=await create('XF 95');
    await t.db.query('update vehicles set vin=$1 where id=$2',['TEST1234567890123',truck.id]);
    const preview={action:'preview',vehicleId:truck.id,category:'air',sheet:['1891431']};
    const run=(b:object)=>t.api('POST','/api/admin/shop/archive',b,admin.token);
    const p=ok(await run(preview));
    assert.equal(p.list[0].article,'1891431');
    assert.deepEqual(ok(await run({...preview,vehicleId:other.id})).missing,['1891431']);
    assert.deepEqual(ok(await run({...preview,category:'cabin'})).missing,['1891431']);
    const calls:string[]=[];
    const shop=new ShopService(t.db,null!,t.app.settings,createOriginalLookup({
      search:async n=>{calls.push(n);return []},withCrosses:async()=>[]
    }));
    const search=(id:string)=>shop.search('','air',0,24,{},false,true,{kind:'vehicle',id});
    await search(truck.id);
    assert.deepEqual(calls,[]);
    ok(await run({...preview,action:'add',revision:p.revision,evidence:'Учебный пример',articles:preview.sheet}));
    await search(second.id);
    await search(other.id);
    assert.deepEqual(calls,[]);
    await search(truck.id);
    assert.deepEqual(calls,['1891431']);
    await t.db.query("update vehicles set model='XF 95' where id=$1",[truck.id]);
    assert.equal((await search(truck.id)).total,0);
  }finally{await t.close();}
});

test('explicit model names in long grouped labels stay available on short vehicle cards',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79997111124','client');
    for(const [brand,model,category,number] of [
      ['Hino','FD164LA','filtration','234011330'],
      ['IHC','2574 S Series','filtration','482646C91'],
      ['Scania','4 серия','air','1378162']
    ]){
      const v=ok(await t.api('POST','/api/vehicles',{brand,model,year:2000},client.token));
      const preview=ok(await t.api('POST','/api/admin/shop/archive',{action:'preview',vehicleId:v.id,category,sheet:[number]},admin.token));
      assert.equal(preview.list[0]?.article,number,brand);
      assert.deepEqual(preview.current,[]);
      assert.ok(archivePage(category,brand+' '+model+' '+number,0,24).rows.some(p=>p.article===number&&p.brand===brand),brand);
    }
  }finally{await t.close();}
});

test('exact lookup excludes mixed directories but keeps commercial and independent truck records',()=>{
  for(const [brand,n] of [['Volvo','11003672'],['Renault','0001395136'],['Mercedes-Benz','A0001440718']]){
    for(const category of ['all','brakes']){
      assert.ok(!archivePage(category,n,0,24).rows.some(p=>p.brand===brand));
    }
  }
  for(const [brand,n] of [['DAF','0002451'],['Iveco','10005011'],['Scania','102088'],
    ['Volvo','1062547'],['Renault','5001863904'],['Mercedes-Benz','0004301215']]){
    assert.ok(archivePage('all',n,0,24).rows.some(p=>p.brand===brand&&p.article===n),brand+' '+n);
  }
});

test('scoped all-category search returns reviewed local crosses without category bleed and rechecks approvals',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79997111124','client');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const v=ok(await t.api('POST','/api/vehicles',{brand:'Вольво',model:'FH12',year:1999},client.token));
    const other=ok(await t.api('POST','/api/vehicles',{brand:'Вольво',model:'FH12',year:1999},client.token));
    const product=async(category:string,article:string,brand:string,name:string,price:number)=>ok(await t.api('POST',
      '/api/admin/shop/products',{category,article,brand,name,price,stock:0},admin.token));
    const light=await product('light','123-001','Volvo','Учебная деталь A',200000);
    const electric=await product('electric','123-002','Volvo','Учебная деталь B',200000);
    const a=await product('light','123-003','DT','Учебный аналог A',160000);
    const b=await product('electric','123-003','DT','Учебный аналог B',180000);
    const wrong=await product('fuel','123-003','DT','Учебный аналог C',220000);
    const absent=await product('light','123-004','DT','Чужая деталь',190000);
    const fit=async(ids:string[],original:boolean,target=v.id)=>{
      const body={target:{kind:'vehicle',id:target},productIds:ids,original};
      const path='/api/admin/shop/fitments';
      const preview=ok(await t.api('POST',path,{...body,action:'preview'},admin.token));
      ok(await t.api('POST',path,{...body,action:'confirm',revision:preview.revision,evidence:'Учебный источник'},admin.token));
    };
    await fit([light.id,electric.id],true);
    await fit([a.id,b.id,wrong.id],false);
    await fit([absent.id],false,other.id);
    const reader={search:async(n:string)=>[{brand:'Volvo',article:n,partId:n==='123-001'?'1':'2',description:null}],
      withCrosses:async()=>[{brand:'DT',article:'123003',partId:'3',name:'Аналог',cost:100000},
        {brand:'DT',article:'123004',partId:'4',name:'Другой аналог',cost:100000}]};
    const lookup=createOriginalLookup(reader);
    const shop=new ShopService(t.db,null!,t.app.settings,lookup);
    const target={kind:'vehicle' as const,id:v.id};
    const one=await shop.search('Вольво FH12 Учебная деталь','light',0,24,{},false,true,target);
    assert.deepEqual(one.items.map(p=>[p.id,'oeKind' in p?p.oeKind:undefined]),[[a.id,'cross']]);
    const general=await shop.search('Вольво FH12 Учебная деталь','all',0,24,{},false,true,target);
    assert.deepEqual(new Set(general.items.map(p=>p.id)),new Set([a.id,b.id]));
    assert.ok(general.items.every(p=>p.fitConfirmed&&'oeKind' in p&&p.oeKind==='cross'));
    assert.ok(general.quotes?.every(q=>q.productId===null));
    assert.ok(!JSON.stringify(general).includes(wrong.id));
    assert.ok(!JSON.stringify(general).includes(absent.id));
    assert.equal((await shop.search('Вольво FH16 Учебная деталь','all',0,24,{},false,true,target)).items.length,0);
    // Simulate an administrator withdrawing a fitment just after the known-part
    // lookup. A stale local product must not reach the customer as confirmed.
    const raced:typeof lookup=async (input,known)=>{
      const result=await lookup(input,known);
      await t.db.query('delete from shop_fitments where vehicle_id=$1 and product_id=$2',[v.id,a.id]);
      return result;
    };
    const concurrent=new ShopService(t.db,null!,t.app.settings,raced);
    await assert.rejects(concurrent.search('Вольво FH12 Учебная деталь','light',0,24,{},false,true,target),
      (e:any)=>e.code==='fitment_changed');
    const after=await shop.search('Вольво FH12 Учебная деталь','all',0,24,{},false,true,target);
    assert.deepEqual(after.items.map(p=>p.id),[b.id]);
    assert.ok(!after.quotes?.some(q=>q.category==='light'&&q.article==='123003'),'withdrawn exact fit cannot reappear as an unconfirmed cross quote');
    assert.doesNotMatch(JSON.stringify(after),/product_revision|fit_revision/);
  }finally{await t.close();}
});

test('truck series enrichment finds the exact manufacturer part in the expected assembly',()=>{
  const examples = [
    { query:'DAF CF 1147590', category:'filtration', brand:'DAF', article:'1147590' },
    { query:'Mercedes-Benz ACTROS 0000180180', category:'engine', brand:'Mercedes-Benz', article:'0000180180' },
    { query:'Volvo FE 1069140', category:'drivetrain', brand:'Volvo', article:'1069140' },
    { query:'Scania 2 / 3 1010154', category:'brakes', brand:'Scania', article:'1010154' },
  ];
  for (const {query, category, brand, article} of examples) {
    const matches = (part:{brand:string;article:string}) => part.brand===brand && part.article===article;
    assert.ok(archivePage(category,query,0,24).rows.some(matches),query);
    assert.ok(!archivePage('light',query,0,24).rows.some(matches),query);
  }
});
