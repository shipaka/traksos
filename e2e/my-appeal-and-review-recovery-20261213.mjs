import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://my-appeal-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist'),rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-my-appeal';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const openedAt='2026-12-13T10:00:00Z';
async function run(width,height,role){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<800?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 let cases=[],reviewA=false,reviewB=false,mode='bad';const errors=[],writes=[];
 const record=(id,text,kind)=>({id,number:kind==='appeal'?79:93,kind,kindName:kind==='appeal'?'Обжалование':'Отзыв',title:'Учебное обращение',status:'open',text,createdAt:openedAt});
 try{
 p.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.token','fixture-appeal-only');});
 await ctx.routeWebSocket('**/ws?*',()=>{});
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()==='POST'&&['/api/appeals','/api/reviews/r-a/contest','/api/reviews/r-b/contest'].includes(a)){
   const body=q.postDataJSON();writes.push({a,text:body.text});if(mode==='bad')return r.fulfill({status:400,json:{error:'fixture_only',message:'Уточните описание фактов.'}});
   const isAppeal=a==='/api/appeals';const v=record('fixture-'+writes.length,body.text,isAppeal?'appeal':'review');
   if(!isAppeal){if(a.includes('r-a'))reviewA=true;else reviewB=true;}
   cases.push(v);
   return mode==='lost'?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный ответ потерян'}}):ok(v);
  }
  if(q.method()!=='GET')return r.abort();
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:'qa-'+role,name:'Учебный исполнитель',roles:[role]});
  if(a==='/api/my-cases')return ok(cases);
  if(a==='/api/me/reviews')return ok([
   {id:'r-a',text:'Первый учебный отзыв',stars:3,created_at:openedAt,author_name:'Первый автор',disputed:reviewA},
   {id:'r-b',text:'Второй учебный отзыв',stars:4,created_at:openedAt,author_name:'Второй автор',disputed:reviewB}
  ]);
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 const readable=loc=>loc.evaluate(el=>{const s=getComputedStyle(el);return [s.color,s.backgroundColor,s.backgroundImage];});
 const approved=['rgb(23, 33, 44)','rgb(250, 139, 57)','none'];
 const focused=loc=>loc.evaluate(x=>document.activeElement===x);
 const shot=s=>process.env.QA_SHOTS&&[320,1440].includes(width)&&role==='master'?p.screenshot({path:process.env.QA_SHOTS+'/'+width+'-'+s+'.png'}):Promise.resolve();
 await p.goto(base+'/#/appeal');await p.getByText('Обращений пока нет.',{exact:true}).waitFor();
 const description=p.getByRole('textbox',{name:'Описание обращения'}),send=p.getByRole('button',{name:'Отправить модератору',exact:true});
 const beforeUnload=()=>p.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;});
 const text='Учебное обращение: хотелось бы уточнить исход заявки.';
 await description.fill('Кратко');assert.ok(await send.isDisabled());assert.ok(await p.getByText(/не менее 10 символов/).isVisible());
 await p.getByRole('button',{name:'Задержали на прошлом заказе',exact:true}).click();
 await description.fill('Я'.repeat(1990));assert.ok(await send.isDisabled());
 assert.ok(await p.getByText(/не больше 2000 символов/).isVisible());assert.equal(writes.length,0);
 await description.fill(text);assert.deepEqual(await readable(send),approved);assert.ok(await beforeUnload());await shot('draft');
 await send.press('Enter');await p.getByText('Уточните описание фактов.',{exact:true}).waitFor();
 assert.equal(await description.inputValue(),text);assert.ok(await send.isEnabled());
 assert.equal(await p.getByRole('button',{name:/Проверить обращение без повтора/}).count(),0);
 mode='ok';await send.press('Enter');await p.getByText('Обращение сохранено.',{exact:true}).waitFor();
 const summary=p.getByText('Текст обращения №79',{exact:true});await summary.waitFor();assert.equal(await beforeUnload(),false);
 await summary.press('Enter');assert.ok(await p.getByText('Задержали на прошлом заказе. '+text,{exact:true}).isVisible());
 assert.equal(writes.filter(x=>x.a==='/api/appeals').length,2);await shot('saved-body');
 await p.goto(base+'/#/reviews');
 const one=p.locator('.card').filter({hasText:'Первый учебный отзыв'}),two=p.locator('.card').filter({hasText:'Второй учебный отзыв'});
 const open=scope=>scope.getByRole('button',{name:'Оспорить отзыв',exact:true});
 const reason=scope=>scope.getByRole('textbox',{name:'Причина оспаривания отзыва'});
 const contest=scope=>scope.getByRole('button',{name:'Оспорить',exact:true});
 await open(one).press('Enter');assert.ok(await focused(reason(one)));
 await one.getByRole('button',{name:'Отмена',exact:true}).press('Enter');assert.ok(await focused(open(one)));
 await open(one).press('Enter');await reason(one).fill('Учебное оспаривание первого отзыва.');
 assert.deepEqual(await readable(contest(one)),approved);
 mode='bad';await contest(one).press('Enter');const reject=one.getByRole('alert');await reject.waitFor();
 assert.equal(await reject.innerText(),'Уточните описание фактов.');assert.ok(await focused(reason(one)));
 assert.equal(await reason(one).inputValue(),'Учебное оспаривание первого отзыва.');assert.ok(await open(two).isEnabled());
 assert.equal(await p.getByRole('button',{name:/Проверить отзыв без повтора/}).count(),0);await shot('review-rejected');
 await open(two).press('Enter');assert.ok(await focused(reason(two)));
 await reason(two).fill('Учебное оспаривание второго отзыва.');
 mode='lost';await contest(two).press('Enter');
 await p.getByText(/У отзыва подтверждён статус «оспорен»/).waitFor();
 assert.ok(await two.getByText(/оспорен, ждёт модератора/).isVisible());assert.ok(await open(one).isEnabled());
 assert.equal(writes.filter(x=>x.a==='/api/reviews/r-b/contest').length,1);assert.deepEqual(errors,[]);
 console.log('PASS own appeals and reviews',role,width,height);
 }catch(e){console.error(JSON.stringify({role,width,writes,e:String(e),body:(await p.locator('body').innerText()).slice(-3200)}));throw e;}
 finally{await ctx.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(['master','tow'].map(role=>run(...dims,role)));}finally{await browser.close();}
