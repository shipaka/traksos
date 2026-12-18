// Browser regression for background queue refresh, no production traffic.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';

const base=process.env.SANDBOX_BROWSER_BASE_URL??process.env.BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const output=process.env.QA_CAPTURE_DIR;
if(output)await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id='b2000000-0000-4000-8000-000000000001';
const inspectionComment='СевероЗападТракГидравликаСпецТрансСервисПлюсЗаявкаВременнаяОбразец';
const luminance=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
 .reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*v,0);
const inspectionLinkPaint=link=>link.evaluate(e=>{
 const s=getComputedStyle(e), canvas=document.createElement('canvas');canvas.width=canvas.height=1;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 const color=c=>{
  ctx.clearRect(0,0,1,1);ctx.fillStyle=c;ctx.fillRect(0,0,1,1);
  return [...ctx.getImageData(0,0,1,1).data].slice(0,3);
 };
 const stops=s.backgroundImage.match(/(?:rgba?|color|lab|lch|oklab|oklch)\([^()]*\)/g)??[];
 const box=e.getBoundingClientRect(),label=e.firstElementChild,arrow=e.lastElementChild;
 const range=document.createRange();range.selectNodeContents(label);
 const rects=[...range.getClientRects(),arrow.getBoundingClientRect()];
 return {fg:color(s.color),stops:stops.map(color),filter:s.filter,outline:s.outlineStyle,
  focus:e.matches(':focus-visible'),hover:e.matches(':hover'),height:box.height,
  inside:rects.every(r=>r.left>=box.left-1&&r.right<=box.right+1&&r.top>=box.top-1&&r.bottom<=box.bottom+1)};
});
try{
for(const role of ['inspection','insurer']){
 const inspection=role==='inspection';
 const api=inspection?'/api/insurer/inspections/page':'/api/insurer/requests/page';
 const href=(inspection?'#/inspections/':'#/insurance/request/')+id;
 const auth=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
 assert.equal(auth.status,200);
 const {token}=await auth.json();
 const headers={authorization:'Bearer '+token,'content-type':'application/json'};
 const privacy=await fetch(base+'/api/offers/current/privacy',{headers}).then(r=>r.json());
 if(privacy?.id)assert.ok((await fetch(base+'/api/offers/'+privacy.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const sockets=[],writes=[],errors=[];
  let hold=null,change='same',activeInspectionComment=null;
  await c.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.cookie','1');},token);
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url());
    if(u.origin!==base)return r.abort();
    if(req.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(req.method()!=='GET'){writes.push(req.method()+' '+u.pathname);return r.abort();}
    if(inspection&&u.pathname==='/api/insurer/inspections/'+id)
      return r.fulfill({json:{id,number:8201,kind:'inspection',status:'sent_to_partner',insurance_stage:'received',brand:'Scania',model:'R450',year:2024,plate:'А111АА78',comment:inspectionComment}});
    if(u.pathname!==api)return r.continue();
    if(inspection&&activeInspectionComment!==null){
      const row={id,kind:'inspection',number:8201,status:'sent_to_partner',insurance_stage:'received',
        brand:'Scania',model:'R450',plate:'А111АА78',created_at:'2026-12-10T12:00:00Z',comment:activeInspectionComment};
      return r.fulfill({json:{page:Number(u.searchParams.get('page')),pageSize:30,active:1,history:0,
        action:1,working:0,completed:0,stages:{received:1},items:u.searchParams.get('view')==='active'?[row]:[]}});
    }
    if(hold){const current=hold;hold=null;await new Promise(r=>current.resume=r);}
    if(change==='failed')return r.fulfill({status:503,json:{message:'Учебный временный отказ'}});
    const rows=change==='removed'?[]:[{id,kind:inspection?'inspection':'insurance',number:8201,status:'completed',
      insurance_stage:'issued',brand:'Scania',model:inspection?'R450':'R450'+('ДлиннаяМодель'.repeat(10)),plate:'А111АА78',created_at:'2026-12-10T12:00:00Z'}];
    return r.fulfill({json:{page:Number(u.searchParams.get('page')),pageSize:30,active:0,history:rows.length,
     action:0,working:0,completed:rows.length,stages:{completed:rows.length},items:u.searchParams.get('view')==='active'?[]:rows}});
  });
  const p=await c.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
  const until=async f=>{for(let i=0;i<190&&!f();i++)await new Promise(r=>setTimeout(r,50));assert.ok(f(),role+' '+width);};
  const focused=locator=>locator.evaluate(e=>document.activeElement===e);
  const links=p.locator('a[href="'+href+'"]');
  const status=p.getByText(inspection?/Обновляем список техосмотров/:/Обновляем список чатов/);
  const retry=p.getByRole('button',{name:inspection?'Повторить загрузку техосмотров':'Повторить загрузку чатов',exact:true});
  const summary=p.locator('[data-partner-refresh-summary]');
  const frame=async label=>{if(output)await p.screenshot({path:output+'/'+role+'-'+width+'-'+label+'.png'});};
  // Focus alone is not enough: sticky mobile navigation may cover the target.
  const visibleTarget=async()=>links.evaluate(e=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const b=e.getBoundingClientRect();
    resolve([.15,.5,.85].every(f=>e.contains(document.elementFromPoint(b.left+b.width*.5,b.top+b.height*f))));
  }))));
  const reconnect=async()=>{
    const checkpoint={resume:null};
    const count=sockets.length;
    hold=checkpoint;
    await sockets.at(-1).close({code:1011,reason:'synthetic reconnect'});
    await until(()=>sockets.length>count&&typeof checkpoint.resume==='function');
    await status.waitFor();
    return checkpoint.resume;
  };
  try{
   if(inspection){
     if(width<900){
       for(const comment of ['Короткий комментарий',inspectionComment.repeat(5)]){
         activeInspectionComment=comment;
         await p.goto(base+'/#/inspections');
         await p.reload();
         const helper=p.getByRole('button',{name:'Открыть TrakBot',exact:true});
         const field=p.getByRole('textbox',{name:'Комментарий или причина отказа'});
         await field.waitFor();await helper.waitFor();
         assert.equal(await p.locator('.trakbot-dock-launcher').count(),0,'no floating launcher over inspection input');
         const target=await helper.boundingBox();
         assert.ok(target&&target.width>=44&&target.height>=44,'helper minimum target');
         await field.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
         const hit=await field.evaluate(e=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
           const r=e.getBoundingClientRect(),y=r.top+r.height/2;
           const points=[.15,.5,.85].map(f=>({x:r.left+r.width*f,y}));
           resolve({points,ok:points.every(p=>e.contains(document.elementFromPoint(p.x,p.y)))});
         }))));
         assert.ok(hit.ok,'visible inspection input must receive all three touches: '+JSON.stringify(hit));
         await p.touchscreen.tap(hit.points[2].x,hit.points[2].y);
         assert.ok(await focused(field),'touch focuses the input, not TrakBot');
         const dialog=p.getByRole('dialog',{name:'TrakBot — личный помощник'});
         assert.equal(await dialog.count(),0);
         await helper.tap();await dialog.waitFor();
         await dialog.getByRole('button',{name:'Закрыть TrakBot',exact:true}).click();
         await dialog.waitFor({state:'hidden'});assert.ok(await focused(helper));
         await helper.press('Enter');await dialog.waitFor();
         await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
         assert.ok(await focused(helper),'Escape returns focus to the inspection shortcut');
         console.log('PASS inspection helper and input hit test',width,height,comment.length);
       }
       activeInspectionComment=null;
     }
     await p.goto(base+'/#/inspections/'+id);
     const comment=p.locator('.and20-inspection-vehicle p');
     await comment.waitFor();
     assert.ok((await comment.textContent()).includes(inspectionComment));
     const geometry=await comment.evaluate(node=>{
       const dims=box=>({left:box.left,right:box.right,top:box.top,bottom:box.bottom});
       const pane=node.getBoundingClientRect();
       const commentText=node.lastChild;
       const range=document.createRange();
       range.selectNodeContents(commentText);
       const rects=[...range.getClientRects()];
       const style=getComputedStyle(node);
       return {
         fits:rects.length>0&&rects.every(r=>r.left>=pane.left-1&&r.right<=pane.right+1),
         paragraph:dims(pane),card:dims(node.parentElement.getBoundingClientRect()),
         text:rects.map(dims),textLength:commentText.textContent.length,childType:commentText.nodeType,
         screen:[innerWidth,innerHeight],scroll:[scrollX,scrollY],
         fontStatus:document.fonts.status,fontSize:style.fontSize,fontFamily:style.fontFamily,
         whiteSpace:style.whiteSpace,wrap:style.overflowWrap,
       };
     });
     assert.ok(geometry.fits,'the whole customer comment must be readable inside its card: '+
       JSON.stringify({width,height,route:new URL(p.url()).hash.split('/').slice(0,2).join('/'),...geometry}));
     await p.getByRole('heading',{name:'Этапы работы',exact:true}).waitFor();
     await comment.evaluate(e=>e.scrollIntoView({block:'center'}));
     await frame('long-comment');
     console.log('PASS inspection comment fits',width,height);
   }
   await p.goto(base+(inspection?'/#/inspections/processing':'/#/insurance/chats'));
   await p.getByRole('button',{name:inspection?'История техосмотров':'История',exact:true}).click();
   await links.waitFor();await until(()=>sockets.length>0);
   const history=p.getByRole('button',{name:inspection?'История техосмотров':'История',exact:true});
   await history.focus();
   for(let i=0;i<20&&!(await focused(links));i++)await p.keyboard.press('Tab');
   assert.ok(await focused(links),'first result reachable via keyboard');
   assert.ok(await visibleTarget(),'focused result hidden by fixed chrome');
   if(!inspection){
     const layout=await links.evaluate(a=>{
       const label=a.querySelector('.insurance-chat-row-fields'), box=label.getBoundingClientRect();
       const ranges=[...label.children].map(node=>{
         const range=document.createRange();range.selectNodeContents(node);
         return [...range.getClientRects()].map(r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom}));
       });
       return ranges.length===3&&ranges.every(group=>group.length&&group.every(r=>r.left>=box.left-1&&r.right<=box.right+1))
         &&ranges.slice(1).every((group,index)=>group[0].top>ranges[index].at(-1).bottom);
     });
     assert.ok(layout,'vehicle, case timestamp and stage are separated even with a long model');
   }
   if(inspection){
     assert.equal(await links.getAttribute('href'),href);
     // QA24H-101-01: check the actual gradient endpoints, focus outline,
     // and arrow/label layout without changing the existing readback scenario.
     for(const state of ['focus','hover','default']){
       if(state==='hover')await links.hover();
       if(state==='default'){await p.mouse.move(0,0);await history.focus();}
       await p.waitForTimeout(160);
       const paint=await inspectionLinkPaint(links);
       assert.ok(paint.inside&&paint.height>=44,'the title and arrow stay in the target');
       assert.equal(paint.filter,'none','hover must not brighten the verified gradient');
       assert.equal(paint.stops.length,2);
       if(state==='hover')assert.ok(paint.hover);
       if(state==='focus')assert.ok(paint.focus&&paint.outline==='solid');
       const floor=Math.min(...paint.stops.map(color=>{
         const [d,l]=[luminance(paint.fg),luminance(color)].sort((a,b)=>a-b);
         return (l+.05)/(d+.05);
       }));
       assert.ok(floor>=4.5,'inspection action has low contrast: '+floor+' '+state);
       console.log('PASS inspection open action',width,height,state,floor.toFixed(2));
     }
     await links.focus();
     assert.ok(await visibleTarget());
   }
   await frame('keyboard');
   let resume=await reconnect();
   assert.ok(await focused(links),'focused link unmounted during background read');
   assert.ok(await visibleTarget(),'background status obscures focused result');
   await frame('pending');
   resume();
   await status.waitFor({state:'hidden'});
   assert.ok(await focused(links),'unchanged row should retain focus');
   assert.ok(await visibleTarget(),'focused result should remain visible after refresh');

   resume=await reconnect();change='failed';resume();
   await retry.waitFor();
   assert.ok(await focused(retry),'failed background request must focus retry');
   await frame('retry');
   change='same';await retry.press('Enter');await links.waitFor();
   await links.focus();
   resume=await reconnect();const search=p.locator('main').getByRole('searchbox').first();
   await search.focus();change='failed';resume();
   await retry.waitFor();assert.ok(await focused(search),'must not steal focus from search');
   change='same';await retry.click();await links.waitFor();

   await links.focus();resume=await reconnect();change='removed';resume();
   await links.waitFor({state:'hidden'});
   assert.ok(await focused(summary),'removed row must fall back to queue summary');
   await frame('removed');
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS partner background refresh',role,width,height);
  }finally{await c.close();}
 }
}
}finally{await browser.close();}
