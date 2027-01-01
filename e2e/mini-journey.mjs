// Local built bundle, intercepted synthetic API only. No live journal data.
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const origin='http://mini-journey.invalid',root=resolve('web/dist');
const vehicle='11111111-1111-4111-8111-111111111111',profile='Scania · G';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{
  for(const admin of [false,true])for(const width of [320,390,1440]){
    const ctx=await browser.newContext({viewport:{width,height:820},locale:'ru-RU',serviceWorkers:'block',
      ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
    try{
      const errors=[];
      let paused=false,reads=0;
      const panel='/api/admin/mini-research/journal';
      await ctx.addInitScript(role=>{
        localStorage.setItem('traksos.token','fixture');
        localStorage.setItem('traksos.mode',role);
        localStorage.setItem('traksos.cookie','1');
      },admin?'admin':'owner');
      await ctx.routeWebSocket('**/ws?*',()=>{});
      await ctx.route('**/*',async r=>{
        const url=new URL(r.request().url()),a=url.pathname,json=data=>r.fulfill({json:data});
        if(url.origin!==origin)return r.abort();
        if(!a.startsWith('/api/')){
          const path=resolve(root,a==='/'?'index.html':'.'+a);
          if(!path.startsWith(root+'/'))return r.abort();
          return r.fulfill({path,contentType:mime[extname(path)]}).catch(()=>r.fulfill({status:404,body:''}));
        }
        if(a==='/api/me')return json({id:'mini-qa',roles:admin?['admin']:['client','owner'],name:'Тест'});
        if(a==='/api/health')return json({ok:true,sandbox:true});
        if(a==='/api/auth/realtime-ticket')return json({ticket:'fixture-only'});
        if(a===panel+'/policy'){
          const body=r.request().postDataJSON();
          assert.equal(body.profile,profile);paused=body.paused;return json(body);
        }
        if(a===panel)return json({enabled:true,items:[{profile,paused,sessions:2,latest:null}]});
        if(a===panel+'/export'){
          const cursor=url.searchParams.get('after');
          if(cursor){assert.equal(cursor,'1');assert.equal(url.searchParams.get('until'),'2');}
          reads++;
          return json({schema:1,items:[{seq:cursor?'2':'1'}],until:'2',next:cursor?null:'1'});
        }
        if(a==='/api/me/mini-subscription')return json({active:true,hasKey:true,expiresAt:1900000000000});
        if(a==='/api/me/mini-garage')return json({items:[{id:vehicle,brand:'Scania',model:'G',plate:'Тест'}]});
        if(a==='/api/me/mini-trailers')return json({items:[]});
        if(a==='/api/me/mini-reports'){
          assert.equal(url.searchParams.get('vehicleId'),vehicle);
          return json({items:[{id:'sample',garage_vehicle_id:vehicle,observed_at:'2026-12-30T10:00:00Z',received_at:'2026-12-30T10:01:00Z',
            payload:{kind:'LIVE_READ',blockLabel:'Опрос Mini · 2011',vehicle:'TRUCK',maker:'Scania',model:'G',outcome:'PARTIAL',
              details:['Двигатель · 4106','Тормоза · ответ не подтверждён'],apkVersion:2}}],next:null});
        }
        return json([]);
      });
      const p=await ctx.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(String(e)));
      await p.goto(origin+(admin?'/#/admin/mini-research':'/#/mini-diagnostic/'+vehicle));
      const button=name=>p.getByRole('button',{name,exact:true});
      if(admin){
        await button('Открыть профили').click();
        await button('Остановить сбор').click();
        await button('Возобновить сбор').waitFor();
        assert.equal(paused,true);
        const event=p.waitForEvent('download');
        await button('Скачать все одним файлом').click();
        const file=await event;
        assert.deepEqual(JSON.parse(await fs.readFile(await file.path(),'utf8')).items,[{seq:'1'},{seq:'2'}]);
        assert.equal(reads,2);
        await button('Возобновить сбор').click();await button('Остановить сбор').waitFor();
        assert.equal(paused,false);
      }else{
        await button('К истории').click();
        await p.locator('summary').filter({hasText:'Опрос Mini'}).click();
        await p.getByText('Двигатель · 4106',{exact:true}).waitFor();
        assert.equal(await p.getByText(/Результат офлайн-разбора/).count(),0);
        assert.equal(await p.getByRole('link',{name:'К карточке техники'}).getAttribute('href'),'#/garage/'+vehicle);
      }
      if(process.env.QA_LOG)await p.screenshot({path:process.env.QA_LOG+'/'+(admin?'admin':'owner')+width+'.png'});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow '+width);
      assert.deepEqual(errors,[]);
      console.log(admin?'admin':'owner',width,'ok');
    }finally{await ctx.close();}
  }
}finally{await browser.close();}
