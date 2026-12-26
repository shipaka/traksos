import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// A real HTTP app and PostgreSQL test. The supplier transport is installed
// before importing the app; the reader captures it, and all other HTTP uses
// the normal local test server. No network request reaches a real supplier.
const dir=await mkdtemp(join(tmpdir(),'shop-scoped-race-'));
const authFile=join(dir,'fixture');
await writeFile(authFile,'Authorization: Basic dGVzdDp0ZXN0',{mode:0o600});
const parts=new Map<string,string>();
const calls:string[]=[];
const gates=new Map<string,ReturnType<typeof gate>>();
function gate(){
  let entered!:()=>void,release!:()=>void;
  const started=new Promise<void>(r=>entered=r),unblocked=new Promise<void>(r=>release=r);
  return {entered,release,started,unblocked};
}
const fixtureFetch:typeof fetch=async input=>{
  const url=new URL(String(input));
  assert.equal(url.origin,'https://api.autokontinent.ru');
  if(url.pathname.endsWith('/part.json')){
    const article=url.searchParams.get('part_code')??'',id=parts.get(article);
    calls.push('part:'+article);
    return Response.json(id?[{part_id:id,brand_name:'Volvo',part_code:article}]:[]);
  }
  assert.ok(url.pathname.endsWith('/price.json'));
  const id=url.searchParams.get('part_id')??'';
  calls.push('price:'+id);
  const current=gates.get(id);assert.ok(current,'unexpected price request');
  current.entered();await current.unblocked;
  const original=[...parts.entries()].find(([,partId])=>partId===id)?.[0];assert.ok(original);
  return Response.json([{part_id:Number(id),brand_name:'Volvo',part_code:original,part_name:'Учебный оригинал',
    price:1000,quantity:'2',warehouse_id:10,package:1,currency_name:'RUB'},
    {part_id:99,brand_name:'DT',part_code:'RACE-'+id,part_name:'Учебный аналог',
    price:1000,quantity:'2',warehouse_id:10,package:1,currency_name:'RUB'}]);
};
const savedFetch=globalThis.fetch,savedOffers=process.env.TRAKSOS_SHOP_LIVE_OFFERS,savedAuth=process.env.AUTOKONTINENT_AUTH_FILE;
let helper:typeof import('./helpers.ts');
try{
  globalThis.fetch=fixtureFetch;
  process.env.TRAKSOS_SHOP_LIVE_OFFERS='1';process.env.AUTOKONTINENT_AUTH_FILE=authFile;
  helper=await import('./helpers.ts');
}finally{
  globalThis.fetch=savedFetch;
  if(savedOffers===undefined)delete process.env.TRAKSOS_SHOP_LIVE_OFFERS;else process.env.TRAKSOS_SHOP_LIVE_OFFERS=savedOffers;
  if(savedAuth===undefined)delete process.env.AUTOKONTINENT_AUTH_FILE;else process.env.AUTOKONTINENT_AUTH_FILE=savedAuth;
}
const {setup,ok}=helper!;
const entered=async(g:ReturnType<typeof gate>)=>Promise.race([g.started,new Promise<never>((_,reject)=>{
  setTimeout(()=>reject(new Error('supplier fixture not reached')),10000).unref();
})]);

test('scoped supplier response does not survive driver reassign, session logout or a changed booking target',{timeout:120_000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),owner=await t.login('+79997111124','client'),driver=await t.login('+79997111125','driver');
    const assign=(id:string)=>t.api('POST',`/api/vehicles/${id}/driver`,{phone:'+79997111125'},owner.token);
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const v=ok(await t.api('POST','/api/vehicles',{brand:'Вольво',model:'FH12',year:1999},owner.token));
    const other=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX',year:2013},owner.token));
    await t.db.query('update vehicles set vin=$1 where id=$2',['TEST1234567890123',v.id]);
    const path='/api/admin/shop/archive',body={action:'preview',vehicleId:v.id,category:'light'};
    const available=ok(await t.api('POST',path,body,admin.token));
    const third=available.list.find((x:any)=>x.rank>=0&&!['8191739','1623726'].includes(x.article));
    assert.ok(third);
    const articles=['8191739','1623726',third.article];
    articles.forEach((article,i)=>parts.set(article,String(i+1)));
    const preview=ok(await t.api('POST',path,{...body,sheet:articles},admin.token));
    assert.deepEqual(new Set(preview.list.map((x:any)=>x.article)),new Set(articles));
    ok(await t.api('POST',path,{...body,sheet:articles,action:'add',articles,revision:preview.revision,evidence:'Учебный источник'},admin.token));
    const search=(article:string,context:string)=>`/api/shop/search?category=light&q=${encodeURIComponent(article)}&${context}`;
    const vehicleQuery=(article:string)=>search(article,'vehicleId='+v.id);
    ok(await assign(v.id));
    const one=gate();gates.set('1',one);
    const pending=t.api('GET',vehicleQuery(articles[0]),undefined,driver.token);
    await entered(one);
    ok(await assign(other.id));
    assert.equal((await t.api('GET',vehicleQuery(articles[0]),undefined,driver.token)).status,403);
    // The archive OE remains valid for the owner, even when the driver is reassigned.
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from shop_vehicle_oe where vehicle_id=$1',[v.id]))?.n,3);
    one.release();
    const stale=await pending;
    assert.equal(stale.status,403,'former driver must not see the delayed quote');
    assert.equal(stale.body.quotes,undefined);
    const rightful=ok(await t.api('GET',vehicleQuery(articles[0]),undefined,owner.token));
    assert.equal(rightful.quotes[0].oeArticle,articles[0]);
    assert.equal(rightful.quotes[0].article,articles[0]);
    assert.equal(rightful.quotes[0].original,true);
    assert.ok(!rightful.quotes.some((q:any)=>q.article==='RACE-1'),'unreviewed cross must stay out of VIN-scoped results');

    ok(await assign(v.id));
    const two=gate();gates.set('2',two);
    const loggedOut=t.api('GET',vehicleQuery(articles[1]),undefined,driver.token);
    await entered(two);
    ok(await t.api('POST','/api/auth/logout',{},driver.token));
    assert.equal((await t.api('GET',vehicleQuery(articles[1]),undefined,driver.token)).status,401);
    two.release();
    const revoked=await loggedOut;
    assert.equal(revoked.status,401,'the revoked session must not receive the delayed quote');
    assert.equal(revoked.body.quotes,undefined);

    // Both vehicles still belong to the owner. Merely checking the booking
    // again is insufficient if that booking now points to a different target.
    const service=await t.login('+79997111126','service');
    const center=ok(await t.api('PUT','/api/base',{name:'Учебная рембаза',address:'Тестовый адрес 1',
      staff:{electric:'own'},accepts:['quick','day']},service.token)).center;
    ok(await t.api('POST',`/api/admin/services/${center.id}/verify`,{decision:'approved'},admin.token));
    const day=new Date(t.clock.now().getTime()+3*3600_000).toISOString().slice(0,10);
    const booking=ok(await t.api('POST',`/api/services/${center.id}/book`,{vehicleId:v.id,need:'electric',day,arrival:'self'},owner.token));
    const bookingQuery=search(articles[2],'bookingId='+booking.id);
    const three=gate();gates.set('3',three);
    const oldTarget=t.api('GET',bookingQuery,undefined,owner.token);
    await entered(three);
    // Simulate a corrected booking binding in the disposable database.
    await t.db.query('update service_bookings set vehicle_id=$2 where id=$1',[booking.id,other.id]);
    assert.equal(ok(await t.api('GET','/api/bookings/'+booking.id,undefined,owner.token)).vehicleId,other.id);
    assert.equal(ok(await t.api('GET',bookingQuery,undefined,owner.token)).quotes?.length??0,0);
    three.release();
    const changed=await oldTarget;
    assert.equal(changed.status,409,'same booking URL now refers to a different vehicle');
    assert.equal(changed.body.error,'shop_target_changed');
    assert.equal(changed.body.quotes,undefined);
    assert.deepEqual(calls,articles.flatMap((article,i)=>['part:'+article,'price:'+String(i+1)]));
  }finally{
    for(const g of gates.values())g.release();
    await t.close();await rm(dir,{recursive:true,force:true});
  }
});
