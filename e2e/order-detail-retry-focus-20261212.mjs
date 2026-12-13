import assert from 'node:assert/strict';

// Browser acceptance only. A 503 is intercepted on the harmless order read;
// confirmation, chat and payment writes are neither performed nor simulated.
export async function verifyOrderRetryFocus({page,url,order,owner,width,capture}){
  assert.match(new URL(url).hostname,/^(?:localhost|127\.0\.0\.1|traksos-client-detail\.test)$/);
  const endpoint='/api/orders/'+order.id, matches=u=>u.pathname===endpoint;
  const snapshot={...order,you:'client',status:'awaiting_owner',ownerNote:'Учебный запрос',
    actions:[],unilateralClosure:null,performer:null,events:[],paymentMethod:'cash'};
  let fail=true,hold=false,release,reads=0;
  let writes=0;
  const interceptor=async r=>{
    if(r.request().method()!=='GET'){writes++;return r.abort();}
    reads++;
    if(hold)await new Promise(resolve=>{release=resolve;});
    if(fail)return r.fulfill({status:503,json:{error:'Учебный сбой чтения'}});
    return r.fulfill({json:snapshot});
  };
  await page.route(matches,interceptor);
  const retry=page.getByRole('button',{name:'Повторить загрузку заявки',exact:true});
  const heading=page.getByRole('heading',{name:new RegExp('^№'+order.number+' · ')});
  const focused=target=>target.evaluate(el=>document.activeElement===el);
  const hasRead=async fn=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(r=>setTimeout(r,25));}assert.fail('expected a held order read');};
  try{
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    await retry.waitFor();
    hold=true;await retry.press('Enter');
    await hasRead(()=>!!release);
    assert.equal(await retry.getAttribute('aria-disabled'),'true');
    assert.equal(await focused(retry),true,'pending keeps the same focused control');
    const pendingReads=reads;
    await retry.press('Enter');
    assert.equal(reads,pendingReads,'second Enter does not make another read');
    hold=false;release();release=null;
    await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Повторить загрузку заявки'&&b.getAttribute('aria-disabled')==='false'));
    assert.equal(await focused(retry),true,'second 503 keeps retry focused');
    fail=false;await retry.press('Enter');
    await heading.waitFor();
    assert.equal(await focused(heading),true,'successful repeat focuses the restored order number');
    await heading.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const geometry=await heading.evaluate(e=>{
      const r=e.getBoundingClientRect();
      const head=document.querySelector('header.top')?.getBoundingClientRect().bottom??0;
      const nav=document.querySelector('nav.tabbar')?.getBoundingClientRect();
      const limit=nav&&nav.top>head&&nav.top<innerHeight?nav.top:innerHeight;
      return {top:r.top,bottom:r.bottom,head,limit};
    });
    assert.ok(geometry.top>=geometry.head-1&&geometry.bottom<=geometry.limit+1,JSON.stringify(geometry));
    await page.getByText('Ждём решения владельца. Поиск ещё не запущен.').waitFor();
    assert.equal(await page.getByRole('button',{name:'Подтвердить',exact:true}).count(),owner?1:0);
    if(capture)await capture('recovered');
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(()=>document.activeElement!==document.body&&!!document.activeElement?.closest('main')));
    fail=true;await page.reload();await page.waitForLoadState('networkidle');await retry.waitFor();
    hold=true;await retry.press('Enter');await hasRead(()=>!!release);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await focused(retry),false);
    fail=false;hold=false;release();release=null;
    await heading.waitFor();
    assert.equal(await focused(heading),false,'focus deliberately moved during retry must not be stolen');
    await page.reload();await heading.waitFor();
    assert.equal(await focused(heading),false,'normal card load does not move focus');
    assert.equal(writes,0);
    console.log('PASS order detail retry focus',width,owner?'owner':'driver');
  }finally{if(release)release();await page.unroute(matches,interceptor);}
}
