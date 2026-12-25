import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
const base=process.env.SANDBOX_BROWSER_BASE_URL??'http://127.0.0.1:8080';
assert.equal(new URL(base).hostname,'127.0.0.1');
const screenshots=process.env.QA_LOG;
if(screenshots)await mkdir(screenshots,{recursive:true});
const first={id:'fixture-a',kind:'service',name:'Альфа, учебный партнёр',lat:60,lng:93};
const second={id:'fixture-b',kind:'service',name:'Бета, учебный партнёр',lat:60,lng:93};
const remote={id:'fixture-c',kind:'service',name:'Якорь, учебная СТО',lat:62,lng:123};
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#204757"/><path stroke="#376575" d="M0 0h256v256H0zM30 50l80 70 70-35 45 45"/></svg>';
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const results=[];
async function run(width,height){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:width===1440?'no-preference':'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const writes=[],errors=[], p=await c.newPage();p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(7500);
 let points=[], failTiles=true, tileReads=0, feedReads=0, stage='setup-to-tile-outage';
 // Failure-only snapshot from fixture DOM; no storage, headers, or unrelated page data.
 const mapFailureSnapshot=()=>p.evaluate(()=>{
   const area=document.querySelector('.tr-network-viewport');
   const footer=document.querySelector('.tr-network-attribution');
   const card=document.querySelector('.tr-network-partner');
   const retry=document.querySelector('.tr-network-basemap-retry button');
   const metrics=e=>{
     if(!e)return null;
     const r=e.getBoundingClientRect(),s=getComputedStyle(e);
     return {rect:{x:r.x,y:r.y,width:r.width,height:r.height,top:r.top,bottom:r.bottom},
       client:{width:e.clientWidth,height:e.clientHeight},scrollHeight:e.scrollHeight,
       style:{display:s.display,position:s.position,top:s.top,bottom:s.bottom,maxHeight:s.maxHeight,overflowY:s.overflowY}};
   };
   const tiles=[...(area?.querySelectorAll('.tr-network-tiles img')??[])].map(img=>{
     // Only numeric map tile coordinates, never a URL, query, or token.
     const key=(img.dataset.tileId??'').match(/(?:^|\/)(\d+\/\d+\/\d+)\.png(?:$|[?#])/)?.[1]??null;
     const left=parseFloat(img.style.left),top=parseFloat(img.style.top);
     const visible=!!area&&left<area.clientWidth&&left+256>0&&top<area.clientHeight&&top+256>0;
     return {key,visible,left,top,complete:img.complete,naturalWidth:img.naturalWidth,
       retrying:img.dataset.retrying==='true',failed:img.dataset.failed==='true',ready:img.dataset.ready==='true'};
   });
   const active=document.activeElement;
   const href=card?.querySelector('a')?.getAttribute('href');
   return {viewport:{innerWidth,innerHeight,visualWidth:visualViewport?.width,visualHeight:visualViewport?.height,dpr:devicePixelRatio},
     area:metrics(area),footer:metrics(footer),card:metrics(card),retry:metrics(retry),
     footerHeight:area?getComputedStyle(area).getPropertyValue('--tr-network-footer-height'):null,
     basemapWarning:area?.dataset.basemapWarning??null,
     selected:href&&/^#\/explore\/sto\/fixture-[abc]$/.test(href)?href:null,
     retryDisabled:retry?.getAttribute('aria-disabled')??null,
     focus:{inArea:!!area?.contains(active),onRetry:active===retry,onCard:!!card?.contains(active),tag:active?.tagName??null},
     tileCount:tiles.length,retryingCount:tiles.filter(t=>t.retrying).length,tiles};
 });
 try{
  await c.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
  await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.hostname==='tile.openstreetmap.org'){tileReads++;return failTiles?r.fulfill({status:503,body:''}):r.fulfill({contentType:'image/svg+xml',body:svg});}
    if(u.origin!==base)return r.abort();
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/public/partner-map'){
      feedReads++;
      return r.fulfill({json:{source:'verified_stationary_opt_in',points}});
    }
    return r.continue();
  });
  const refresh=async next=>{
    points=next;
    const received=p.waitForResponse(r=>r.url().endsWith('/api/public/partner-map'));
    await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await received;
  };
  await p.goto(base+'/#/');
  await p.getByRole('button',{name:'Развернуть карту партнёров',exact:true}).click();
  const dialog=p.getByRole('dialog',{name:'Карта партнёров TrakSOS'}), bounds=dialog.locator('.tr-network-viewport');
  // Preserve both exact status messages consumed by public-service-routing.
  const tileNotice=dialog.locator('.tr-network-tile-status');
  await tileNotice.getByText('Подложка карты не загрузилась.',{exact:true}).waitFor();
  assert.equal(await dialog.locator('.tr-network-marker').count(),0);
  assert.equal(await dialog.locator('.tr-network-tiles img:visible').count(),0);
  await refresh([first,second,remote]);
  await tileNotice.getByText('Подложка карты не загрузилась. Список СТО доступен.',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Показать партнёров (3)',exact:true}).waitFor();
  failTiles=false;
  await dialog.getByRole('button',{name:'Повторить загрузку карты',exact:true}).click();
  await tileNotice.waitFor({state:'hidden'});
  const group=dialog.getByRole('group',{name:'Выбрать СТО из группы',exact:true});
  await dialog.getByRole('button',{name:'Показать 2 партнёров поблизости',exact:true}).press('Enter');
  const row=group.getByRole('button',{name:'СТО '+second.name,exact:true});
  await row.waitFor();await row.focus();
  await refresh([{...first,name:'Альфа Плюс, учебный партнёр'},second,remote]);
  await group.getByText('СТО Альфа Плюс, учебный партнёр',{exact:true}).waitFor();
  const focusAfter=await p.evaluate(()=>document.activeElement?.textContent?.trim());
  const stillSecond=await row.evaluate(e=>document.activeElement===e);
  assert.equal(stillSecond,true,'focus must stay on the selected row');
  if(screenshots&&[390,1440].includes(width))await p.screenshot({path:screenshots+'/'+width+'-cluster.png'});
  await p.keyboard.press('Enter');
  const card=dialog.getByRole('complementary',{name:'Карточка партнёра'});
  await card.waitFor();
  const keyboardOpened=await card.getByRole('link',{name:'Войти для выбора сервиса'}).getAttribute('href');
  assert.equal(keyboardOpened,'#/explore/sto/'+second.id);
  await card.getByRole('button',{name:'Скрыть карточку'}).press('Enter');
  await dialog.getByRole('button',{name:'Показать 2 партнёров поблизости',exact:true}).press('Enter');
  await row.press('Enter');await card.waitFor();
  const link=card.getByRole('link',{name:'Войти для выбора сервиса'});await link.focus();
  await refresh([{...first,name:'Альфа Плюс, учебный партнёр'},{...second,name:'Бета Плюс, учебный партнёр'},remote]);
  await card.getByText('Бета Плюс, учебный партнёр',{exact:true}).waitFor();
  const keptCardFocus=await link.evaluate(e=>document.activeElement===e);
  assert.equal(keptCardFocus,true,'single-card rename keeps CTA');
  await dialog.getByRole('button',{name:'Приблизить карту',exact:true}).click();
  const keepsCardOnZoom=await card.isVisible();
  const priorTiles=tileReads; failTiles=true;
  await dialog.getByRole('button',{name:'Приблизить карту',exact:true}).press('Enter');
  await tileNotice.getByText('Подложка карты не загрузилась. Список СТО доступен.',{exact:true}).waitFor();
  assert.ok(tileReads>priorTiles);
  assert.ok(keepsCardOnZoom,'zoom must not close the selected card');
  assert.equal(await link.getAttribute('href'),'#/explore/sto/'+second.id);
  const retry=dialog.getByRole('button',{name:'Повторить загрузку карты',exact:true});
  // Emulate the 131px wrapped retry footer observed on the hosted 568×320
  // landscape browser, independently of local browser/font wrapping.
  if(width===568&&height===320){
    await p.addStyleTag({content:'.tr-network-viewport[data-basemap-warning="true"] .tr-network-attribution{box-sizing:border-box;min-height:131px}'});
    stage='measured-landscape-retry-footer';
    await p.waitForFunction(()=>{
      const area=document.querySelector('.tr-network-viewport'),footer=document.querySelector('.tr-network-attribution');
      if(!area||!footer)return false;
      const measured=footer.getBoundingClientRect().height;
      return measured>=131&&parseFloat(getComputedStyle(area).getPropertyValue('--tr-network-footer-height'))===Math.ceil(measured);
    });
  }
  stage='card-above-retry-footer';
  await p.waitForFunction(()=>{
    const footer=document.querySelector('.tr-network-attribution');
    const panel=document.querySelector('.tr-network-partner');
    if(!footer||!panel)return false;
    const b=footer.getBoundingClientRect(),a=panel.getBoundingClientRect();
    return a.bottom<=b.top+1;
  });
  if(width===568&&height===320){
    const geometry=await card.evaluate(e=>{
      const r=e.getBoundingClientRect(),footer=e.parentElement.querySelector('.tr-network-attribution').getBoundingClientRect();
      return {cardHeight:r.height,cardBottom:r.bottom,footerTop:footer.top,footerHeight:footer.height,scrollHeight:e.scrollHeight,overflowY:getComputedStyle(e).overflowY};
    });
    assert.ok(geometry.cardHeight>=44&&geometry.footerHeight>=131&&geometry.cardBottom<=geometry.footerTop+1);
    assert.ok(geometry.scrollHeight>geometry.cardHeight&&geometry.overflowY==='auto','short card remains independently scrollable');
  }
  stage='retry-hit-target';
  assert.ok(await retry.evaluate(e=>{const r=e.getBoundingClientRect();const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return hit===e||e.contains(hit);}),width+'x'+height+' retry must be clickable with card open');
  await retry.click();
  stage='failed-tile-retry-settled';
  await p.waitForFunction(()=>document.querySelector('.tr-network-tiles img[data-retrying="true"]')===null);
  stage='retry-remains-available';
  await retry.waitFor();
  if(screenshots&&[390,568,1440].includes(width))await p.screenshot({path:screenshots+'/'+width+'-retry.png'});
  const reads=feedReads;
  const beforeRetry=tileReads;
  stage='successful-tile-retry-and-focus';
  failTiles=false;
  await retry.click();await retry.waitFor({state:'hidden'});
  assert.ok(tileReads>beforeRetry);
  assert.equal(feedReads,reads,'retry must not reload the partner feed');
  assert.equal(await bounds.evaluate(e=>document.activeElement===e),true);
  assert.ok(await card.isVisible());
  // Delay one animation frame so the next deliberate focus lands before
  // the old close callback, as can happen on a busy small-screen runner.
  await p.evaluate(()=>{
    const real=window.requestAnimationFrame;
    const queued=[];
    window.requestAnimationFrame=cb=>{queued.push(cb);return queued.length;};
    window.__flushTestMapRaf=()=>{window.requestAnimationFrame=real;for(const cb of queued)cb(performance.now());delete window.__flushTestMapRaf;};
  });
  const list=dialog.getByRole('button',{name:'Показать партнёров (3)',exact:true});
  await card.getByRole('button',{name:'Скрыть карточку'}).press('Enter');
  await list.focus();
  await p.evaluate(()=>window.__flushTestMapRaf());
  assert.equal(await list.evaluate(e=>document.activeElement===e),true,'old card focus must not steal a newer deliberate focus');
  await p.keyboard.press('Enter');
  const sd=dialog.getByRole('group',{name:'Список подтверждённых СТО',exact:true});
  await sd.getByRole('searchbox').waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  results.push({width,height,stillSecond,focusAfter,keyboardOpened,keptCardFocus,keepsCardOnZoom,tileRetry:true});
 }catch(e){
   let mapFailure=null,snapshotError=null;
   try{mapFailure=await mapFailureSnapshot();}catch(snapshotException){snapshotError=String(snapshotException);}
   if(screenshots){
     try{await p.screenshot({path:screenshots+'/'+width+'-cluster-failure.png',timeout:3000});}
     catch(screenshotException){snapshotError=[snapshotError,String(screenshotException)].filter(Boolean).join('; ');}
   }
   results.push({width,height,stage,error:String(e),errors,writes,tileReads,feedReads,mapFailure,snapshotError});
 }
 finally{await c.close();}
}
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(x=>run(...x)));}
finally{await b.close()}
console.log(JSON.stringify(results,null,2));
assert.equal(results.filter(x=>!x.error).length,4);
