import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://invite-recovery.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-invite-only';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const deferred=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]) await Promise.all(['client','performer'].map(async who=>{
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);
 let socket,entered,release,holdPage=null,failedPage=null;const requests=[],writes=[],errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 try{
 await c.addInitScript(who=>{localStorage.setItem('traksos.token','qa-invite-only');localStorage.setItem('traksos.mode',who);localStorage.setItem('traksos.cookie','1');},who);
 await c.routeWebSocket('**/ws?*',s=>{socket=s;});
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
  const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()!=='GET'){writes.push(a);return r.abort();}
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:'qa-invite-'+who,name:'Учебный участник',roles:who==='client'?['client']:['master'],performer:who==='performer'?{kind:'master',line_status:'offline'}:null});
  if(a==='/api/me/referral'){
   const page=Number(u.searchParams.get('invitedPage')??0);requests.push(page);
   if(page===holdPage){holdPage=null;entered.go();await release.p;}
   if(page===failedPage)return r.fulfill({status:503,json:{error:'fixture only'}});
   const invited=Array.from({length:page===1?1:100},(_,i)=>({name:page===1?'Последний учебный участник':'Учебный участник '+(i+1),who:'client',at:'2026-12-01T10:00:00Z',earned:0}));
   return ok({code:'qa-invite-'+page,balance:12300,expiringSoon:0,invited,invitedTotal:101,invitedPageSize:100,entries:[],rules:{ttlDays:180,clientSpendCapPct:10,spendCapPct:10,welcome:1000,clientSharePct:10,days:180,performerReward:100,performerJobs:1,serviceReward:100}});
  }
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404});}
 });
 const main=p.locator('main').filter({has:p.locator('h1',{hasText:'Пригласить в TrakSOS'})});
 const summary=p.getByText('Кого пригласили · 101',{exact:true});
 const next=p.getByRole('button',{name:'Следующая',exact:true});
 const terms=main.getByRole('link',{name:/Комиссии, баллы и рефералы/});
 const status=n=>main.getByRole('status').filter({hasText:new RegExp('^Страница '+n+' ·')});
 const failure=main.getByRole('alert').filter({hasText:/Страница 2.*Не удалось загрузить/});
 const ready=async loc=>{await loc.waitFor();assert.equal(await loc.evaluate(e=>document.activeElement===e),true);};
 const fullyVisible=loc=>loc.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));});
 const arm=page=>{holdPage=page;entered=deferred();release=deferred();};
 const hit=async btn=>{
   await Promise.all([btn.press('Enter'),Promise.race([entered.p,p.waitForTimeout(7000).then(()=>{throw Error('referral read not reached')})])]);
 };
 await p.goto(base+'/#/invite');await summary.waitFor();await summary.click();await next.waitFor();
 for(let i=0;i<60&&!socket;i++)await p.waitForTimeout(50);
 assert.ok(socket);
 arm(1);await hit(next);
 await main.getByText('Загружаем страницу 2.',{exact:true}).waitFor();await terms.waitFor();
 assert.equal(await main.getByText('Ваши баллы',{exact:true}).count(),0);
 release.go();await ready(status(2));await main.getByText('Последний учебный участник').waitFor();
 assert.equal(await fullyVisible(status(2)),true);
 assert.equal(await next.isDisabled(),true);

 failedPage=1;socket.send(JSON.stringify({type:'points'}));
 await failure.waitFor();await terms.waitFor();
 assert.equal(await main.locator('h1').count(),1);
 assert.equal(await main.getByText('Ваши баллы',{exact:true}).count(),0);
 assert.equal(await main.getByRole('textbox',{name:'Ваша реферальная ссылка'}).count(),0);
 const retry=main.getByRole('button',{name:'Повторить загрузку страницы 2'});
 failedPage=null;await retry.press('Enter');await ready(status(2));
 assert.deepEqual(requests,[0,1,1,1]);

 failedPage=1;socket.send(JSON.stringify({type:'points'}));await failure.waitFor();
 failedPage=null;arm(1);await hit(retry);
 await terms.focus();release.go();await status(2).waitFor();
 assert.equal(await terms.evaluate(el=>document.activeElement===el),true);
 failedPage=1;socket.send(JSON.stringify({type:'points'}));await failure.waitFor();
 await main.getByRole('button',{name:'К предыдущей странице'}).press('Enter');await ready(status(1));
 assert.equal(requests.at(-1),0);
 // Initial failure before the list has ever been opened: the collapsed
 // details status cannot receive focus, so retry returns to the balance label.
 failedPage=0;await p.reload();
 await main.getByRole('alert').filter({hasText:/Страница 1.*Не удалось загрузить/}).waitFor();
 failedPage=null;await main.getByRole('button',{name:'Повторить загрузку страницы 1'}).press('Enter');
 await ready(main.getByText('Ваши баллы',{exact:true}));
 assert.equal(await main.getByRole('textbox',{name:'Ваша реферальная ссылка'}).count(),1);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
 assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
 console.log('PASS referral page focus, preserved help and read-only retry',who,width,height);
 }catch(e){if(!p.isClosed())console.error(who,width,requests,errors,await p.locator('body').innerText().then(s=>s.slice(0,480)));throw e;}
 finally{release?.go();await c.close();}
}));}finally{await browser.close();}
