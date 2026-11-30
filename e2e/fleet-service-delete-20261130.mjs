// Real local server + actual Garage screen. Never use customer data or production.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';

const base=new URL(process.env.BASE_URL??'http://localhost:8080');
if(!['localhost','127.0.0.1'].includes(base.hostname)||base.username||base.password)
  throw Error('Garage deletion regression requires the disposable local server');
const origin=base.origin;
async function api(method,path,body,token){
  const r=await fetch(origin+path,{method,redirect:'error',headers:{
    'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})
  },body:body===undefined?undefined:JSON.stringify(body)});
  const data=await r.json();
  assert.equal(r.status,200,method+' '+path+': '+JSON.stringify(data));
  return data;
}
const browser=await chromium.launch();
try{
  for(const width of [390,1440]){
    const phone=width===390?'+79996665261':'+79996665262';
    const sms=await api('POST','/api/auth/code',{phone});
    assert.match(sms.devCode??'',/^\d{4,6}$/,'Local test SMS fixture required');
    const account=await api('POST','/api/auth/verify',{
      phone,code:sms.devCode,accountType:'owner',password:'SyntheticA-'+randomUUID()
    });
    assert.ok(account.token&&account.user?.roles?.includes('client'));
    const token=account.token;
    const create=plate=>api('POST','/api/vehicles',{
      brand:'Scania',model:'R520',year:2019,plate
    },token);
    const protectedCar=await create('А961АА178');
    const ordinary=await create('А962АА178');
    const inspection=await api('POST','/api/vehicle-service-requests',{
      vehicleId:protectedCar.id,kind:'inspection',comment:'Synthetic inspection'
    },token);
    const context=await browser.newContext({viewport:{width,height:900},locale:'ru-RU'});
    try{
      await context.route('**/*',route=>{
        const url=new URL(route.request().url());
        return url.origin===origin?route.continue():route.abort();
      });
      await context.addInitScript(t=>{
        localStorage.setItem('traksos.token',t);
        localStorage.setItem('traksos.mode','client');
      },token);
      const page=await context.newPage(),errors=[],deletes=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',req=>{if(req.method()==='DELETE')deletes.push(new URL(req.url()).pathname);});
      await page.goto(origin+'/#/garage',{waitUntil:'domcontentloaded'});
      await page.locator('.app').waitFor();
      for(let i=0;i<6;i++){
        const dialog=page.locator('[role="dialog"]').first();
        if(!await dialog.isVisible())break;
        const check=dialog.locator('input[type="checkbox"]');
        if(await check.count())await check.first().check();
        const accept=dialog.getByRole('button',{name:/Принимаю/});
        if(!await accept.count())break;
        await accept.click();
        await dialog.waitFor({state:'hidden'});
      }
      const cookie=page.getByRole('button',{name:'Понятно',exact:true});
      if(await cookie.isVisible())await cookie.click();
      // Return to garage if an initial consent gate redirected the route.
      await page.evaluate(()=>{location.hash='#/garage';});
      const card=id=>page.locator('[id="garage-vehicle-'+id+'"]');
      const protectedCard=card(protectedCar.id),ordinaryCard=card(ordinary.id);
      await protectedCard.waitFor();await ordinaryCard.waitFor();
      const remove=locator=>locator.getByRole('button',{name:'Удалить',exact:true});
      const confirm=async(locator,accept)=>{
        const pending=page.waitForEvent('dialog');
        const click=remove(locator).click();
        const dialog=await pending;
        assert.equal(dialog.type(),'confirm');
        assert.match(dialog.message(),/Удалить машину/);
        await (accept?dialog.accept():dialog.dismiss());
        await click;
      };
      await confirm(protectedCard,false);
      assert.equal(deletes.length,0,'Dismissed confirmation sent DELETE');
      assert.ok(await protectedCard.isVisible());

      const denied=page.waitForResponse(r=>r.request().method()==='DELETE'&&
        new URL(r.url()).pathname==='/api/vehicles/'+protectedCar.id);
      await confirm(protectedCard,true);
      const rejection=await denied;
      assert.equal(rejection.status(),409);
      assert.equal((await rejection.json()).error,'vehicle_service_history_retained');
      await page.locator('.toast[role="status"]').filter({
        hasText:'сохранена история страхования или техосмотра'
      }).waitFor();
      assert.ok(await protectedCard.isVisible(),'Protected card disappeared after rejection');
      const history=await api('GET','/api/vehicles/'+protectedCar.id+'/service-history',undefined,token);
      assert.ok(history.some(row=>row.id===inspection.id),'Inspection history lost');

      const allowed=page.waitForResponse(r=>r.request().method()==='DELETE'&&
        new URL(r.url()).pathname==='/api/vehicles/'+ordinary.id);
      await confirm(ordinaryCard,true);
      assert.equal((await allowed).status(),200);
      await ordinaryCard.waitFor({state:'detached'});
      await protectedCard.waitFor();
      assert.deepEqual(deletes,['/api/vehicles/'+protectedCar.id,'/api/vehicles/'+ordinary.id]);
      const remaining=await api('GET','/api/vehicles',undefined,token);
      assert.ok(remaining.some(v=>v.id===protectedCar.id));
      assert.ok(!remaining.some(v=>v.id===ordinary.id));
      assert.deepEqual(errors,[]);
      console.log('PASS garage deletion confirmation, protected history and ordinary removal at '+width+'px');
    }finally{await context.close();}
  }
}finally{await browser.close();}
