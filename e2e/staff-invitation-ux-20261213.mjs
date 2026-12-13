import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://127.0.0.1:38351',root=resolve('web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM,args:['--disable-dev-shm-usage']}:{})
const fleet='/api/fleet/staff',platform='/api/platform-staff/cabinet';
const expiry='2026-12-13T21:24:30.000Z';
const testId=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const widths=[[320,568],[390,844],[568,320],[1440,900]];
const out=process.env.QA_SHOTS;
if(out)await fs.mkdir(out,{recursive:true});
const deadlineExpected='Действует до 14.12.2026, 00:24:30 МСК';
function contrast(fg,bg){
 const v=s=>s.match(/[0-9]+/g).slice(0,3).map(Number);
 const L=x=>v(x).map(k=>k/255).map(k=>k<=.04045?k/12.92:((k+.055)/1.055)**2.4).reduce((a,c,i)=>a+c*[.2126,.7152,.0722][i],0);
 const a=L(fg),b=L(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}
try{
 for(const [width,height] of widths){
  for(const [space,kind,tz] of [['platform','manager','Europe/Moscow'],['fleet','manager','Europe/Moscow'],['platform','invite','UTC'],['fleet','invite','Asia/Yekaterinburg']]){
   const isAdmin=space==='platform'&&kind==='manager';
   const touch=width<900;
   const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',timezoneId:tz,serviceWorkers:'block',reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
   const p=await ctx.newPage();p.setDefaultTimeout(7500);
   const writes=[],errors=[],read=[],pending=[];let hold=false,fail=false;
   try{
    p.on('pageerror',e=>errors.push(String(e)));
    await ctx.addInitScript(m=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',m);localStorage.setItem('traksos.token','staff-audit-1750');},isAdmin?'admin':'client');
    await ctx.routeWebSocket('**/ws?*',()=>{});
    await ctx.route('**/*',async r=>{
     const q=r.request(),u=new URL(q.url()),a=u.pathname,j=(json,status=200)=>r.fulfill({status,json});
     if(u.origin!==base)return r.abort();
     if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return j({ticket:'fixture-only'});
     if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
     if(a==='/api/me')return j({id:testId(1),name:'Учебный участник',roles:[isAdmin?'admin':'client'],phone:'+79990000100',platformStaffPilotEnabled:true,fleetStaffPilotEnabled:true});
     if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:rev});
     if(a===platform||a===fleet){
      read.push(a);
      if(hold&&a===(space==='fleet'?fleet:platform))await new Promise(resolve=>pending.push(resolve));
      if(fail&&a===platform)return j({error:'temporary',message:'Временная ошибка HTTP 503'},503);
      return a===platform?j({enabled:true,canManage:isAdmin,assignments:kind==='invite'?[{id:testId(30),role:'analyst',state:'invited',expiresAt:expiry}]:[]}):
        j({enabled:true,contexts:space==='fleet'&&kind==='manager'?[{organizationId:testId(4),membershipId:testId(5),name:'Учебный парк',role:'owner'}]:[],invitations:space==='fleet'&&kind==='invite'?[{id:testId(43),name:'Учебный парк',organizationId:testId(4),role:'mechanic',expiresAt:expiry}]:[]});
     }
     if(a===platform+'/manage')return j({page:1,pageSize:30,total:1,items:[{id:testId(31),role:'advertiser',state:'invited',expiresAt:expiry,name:'Учебный рекламщик'}]});
     if(a.startsWith(fleet+'/organizations/')&&a.endsWith('/manage'))return j({employees:[],vehicles:[],grants:[],pending:[{id:testId(43),name:'Учебное приглашение',role:'mechanic',expiresAt:expiry}]});
     if(a.startsWith(fleet+'/organizations/')&&a.includes('/tasks/archive'))return j({items:[],nextCursor:null});
     if(a==='/api/notifications/unread-count')return j({count:0});
     if(a.startsWith('/api/'))return j([]);
     const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
     return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
    });
    await p.goto(base+'/#/'+space+'-staff');
    const desk=p.locator('.tr-staff-workspace');
    if(kind==='invite'){
     const until=desk.getByText(deadlineExpected,{exact:true});await until.waitFor();
     const cta=desk.getByRole('button',{name:space==='fleet'?'Принять приглашение':'Принять назначение',exact:true});
     await cta.scrollIntoViewIfNeeded();
     const sample=async()=>cta.evaluate(el=>{const s=getComputedStyle(el),b=el.getBoundingClientRect();return {text:s.color,bg:s.backgroundColor,image:s.backgroundImage,size:b.height,focus:s.outlineStyle,focusWidth:s.outlineWidth};});
     const normal=await sample();assert.equal(normal.image,'none');assert.ok(normal.size>=44);
     await p.keyboard.press('Tab');await cta.focus();const focus=await sample();
     assert.equal(await cta.evaluate(e=>e.matches(':focus-visible')),true);
     assert.equal(focus.focus,'solid');assert.ok(parseFloat(focus.focusWidth)>=2);
     await cta.hover();const hover=await sample();
     const levels=[normal,focus,hover].map(c=>contrast(c.text,c.bg));
     assert.ok(levels.every(v=>v>=4.5),JSON.stringify({normal,focus,hover,levels}));
     if(out&&[320,1440].includes(width))await p.screenshot({path:out+'/'+space+'-'+width+'-invite.jpg',quality:72});
     console.log('PASS expiry, size, normal/focus/hover',space,width,height,tz,levels.map(x=>+x.toFixed(2)));
    }else{
     const input=desk.locator('input[type="tel"][data-staff-draft-focus]');
     const select=desk.locator('form select').first();
     const choice=space==='platform'?'advertiser':'accountant';
     await input.fill('+79990000752');await select.selectOption(choice);
     await input.focus();await input.evaluate(e=>{e.setSelectionRange(3,8);window.__auditStaffField=e;});
     const before=await input.inputValue();const prior=read.length;
     const nav=p.locator('header.top .account-menu');assert.equal(await nav.count(),1);
     if(out&&width===320&&space==='platform')await p.screenshot({path:out+'/platform-before.jpg',quality:72});
     hold=true;
     await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
     for(let i=0;i<60&&!pending.length;i++)await new Promise(r=>setTimeout(r,25));
     assert.ok(pending.length>0&&read.length>prior,'real access read after window focus');
     const protectedWhileChecking=!(await input.isVisible());
     hold=false;pending.splice(0).forEach(f=>f());
     await input.waitFor();
     await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     const after=await input.inputValue(),afterRole=await select.inputValue();
     const focused=await input.evaluate(e=>({onField:document.activeElement===e,sameElement:window.__auditStaffField===e,selection:[e.selectionStart,e.selectionEnd],bounds:[e.getBoundingClientRect().left,e.getBoundingClientRect().right,innerWidth]}));
     const deadline=await desk.getByText(new RegExp(deadlineExpected.replace(/[.]/g,'\\.'))).innerText();
     assert.ok(deadline.includes(deadlineExpected));
     assert.ok(protectedWhileChecking);
     assert.equal(after,before);assert.equal(afterRole,choice);
     await p.waitForFunction(()=>document.activeElement===window.__auditStaffField);
     if(width===320&&space==='platform'){
      fail=true;await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await desk.getByText('Временная ошибка HTTP 503',{exact:true}).waitFor();
      assert.equal(await input.count(),0,'private draft exposed after access read failure');
      fail=false;await desk.getByRole('button',{name:'Повторить загрузку',exact:true}).press('Enter');
      await input.waitFor();assert.equal(await input.inputValue(),'');
     }
     if(out&&width===320)await p.screenshot({path:out+'/'+space+'-after.jpg',quality:72});
     console.log('PASS verified focus and sender expiry',space,width,height,focused.sameElement,read.length-prior);
    }
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   }finally{hold=false;pending.splice(0).forEach(f=>f());await ctx.close();}
  }
 }
}finally{await browser.close();}
