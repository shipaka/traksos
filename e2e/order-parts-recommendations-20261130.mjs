// Actual recommendation card/editor, controlled synthetic network and identities.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const bundle=await build({
  stdin:{sourcefile:'parts-browser-entry.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {OrderPartsRecommendationPanel} from './web/src/screens/orderPartsRecommendationPanel.tsx';
    window.__parts={token:'master-session',calls:[]};
    function App(){
      const [scope,setScope]=useState(window.__initial);
      window.__setScope=setScope;
      return <OrderPartsRecommendationPanel {...scope}/>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'parts-controlled-transport',setup(b){
    b.onResolve({filter:/^\.\.\/api\.ts$/},a=>({path:a.path,namespace:'parts-stub'}));
    b.onLoad({filter:/./,namespace:'parts-stub'},()=>({loader:'js',contents:`
      export const getToken=()=>window.__parts.token;
      export class ApiError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}
      window.__partsConflict=()=>new ApiError(409,'parts_stale_revision','stale');
      function call(method,path,body){
        return new Promise((resolve,reject)=>window.__parts.calls.push({method,path,body,token:getToken(),resolve,reject}));
      }
      export const get=path=>call('GET',path);
      export const post=(path,body)=>call('POST',path,body);
    `}));
  }}]
});
const js=bundle.outputFiles[0].text;
const browser=await chromium.launch();
try{
  for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
    const page=await browser.newPage({viewport:{width,height},locale:'ru-RU'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    try{
      const initial={enabled:true,accountId:randomUUID(),role:'master',orderId:randomUUID(),vehicleId:randomUUID()};
      const client={...initial,accountId:randomUUID(),role:'client'};
      const base='/api/orders/'+initial.orderId+'/parts-recommendation';
      await page.route('http://localhost:8765/',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ru"><body><div id="root"></div></body></html>'}));
      await page.goto('http://localhost:8765/');
      await page.evaluate(scope=>{window.__initial={...scope,enabled:false};},initial);
      await page.addScriptTag({content:js});
      await page.waitForFunction(()=>typeof window.__setScope==='function');
      assert.equal(await page.evaluate(()=>window.__parts.calls.length),0);
      const setScope=scope=>page.evaluate(scope=>window.__setScope(scope),scope);
      const wait=async n=>page.waitForFunction(n=>window.__parts.calls.length>=n,n);
      const request=async n=>page.evaluate(n=>{
        const {method,path,body,token}=window.__parts.calls[n];return {method,path,body,token};
      },n);
      const settle=(n,value,kind='ok')=>page.evaluate(({n,value,kind})=>{
        const q=window.__parts.calls[n];
        if(kind==='offline')q.reject(Error('offline'));
        else if(kind==='conflict')q.reject(window.__partsConflict());
        else q.resolve(value);
      },{n,value,kind});
      const button=name=>page.getByRole('button',{name,exact:true});
      await setScope(initial);await wait(1);
      assert.equal((await request(0)).path,base);
      await settle(0,{current:null});
      await page.getByText('Список рекомендаций. Цена, наличие, применяемость, покупка и установка не подтверждены.',{exact:true}).waitFor();
      await button('Составить список запчастей').click();
      for(const [name,qty] of [['Фильтр',2],['Ремень',1]]){
        await button('Добавить позицию').click();
        await page.getByLabel('Название',{exact:true}).last().fill(name);
        const quantity=page.getByLabel(/^Количество \(1–10000\)/).last();
        await quantity.fill('0');
        assert.equal(await quantity.getAttribute('aria-invalid'),'true');
        await quantity.fill(String(qty));
        assert.equal(await quantity.getAttribute('aria-invalid'),'false');
        await page.getByLabel('Назначение',{exact:true}).last().fill('Замена');
      }
      await button('Отправить список клиенту').evaluate(el=>{el.click();el.click();});
      await wait(2);
      assert.equal(await page.evaluate(()=>window.__parts.calls.length),2);
      const first=(await request(1)).body;
      assert.equal(first.revision,1);assert.equal(first.orderId,initial.orderId);
      assert.equal(first.rows.length,2);assert.ok(first.rows.every(row=>row.vehicleId===initial.vehicleId));
      assert.equal((await request(1)).path,base+'/submit');
      await settle(1,null,'offline');
      await button('Повторить тот же запрос').waitFor();
      assert.ok(await page.getByLabel('Название',{exact:true}).first().isDisabled());
      await button('Повторить тот же запрос').click();
      await wait(3);assert.deepEqual(await request(2),await request(1));
      await settle(2,{recommendation:first,replayed:true});
      await wait(4);await settle(3,{current:{recommendation:first,decisions:null}});
      await page.getByText('Редакция №1 · Ожидает решения клиента',{exact:true}).waitFor();

      await page.evaluate(scope=>{window.__parts.token='client-session';window.__setScope(scope);},client);
      await wait(5);await settle(4,{current:{recommendation:first,decisions:null}});
      await button('Согласовать позиции').click();
      assert.ok(await button('Отправить решения клиента').isDisabled());
      await page.getByLabel('Решение',{exact:true}).first().selectOption('accept');
      assert.ok(await button('Отправить решения клиента').isDisabled());
      await page.getByLabel('Решение',{exact:true}).last().selectOption('reject');
      await button('Отправить решения клиента').click();
      await wait(6);
      const review=(await request(5)).body;
      assert.equal((await request(5)).path,base+'/decide');
      assert.deepEqual(review,{proposalId:first.id,revision:1,rows:first.rows.map((row,i)=>({id:row.id,decision:i?'reject':'accept'}))});
      // A different response cannot be represented as a confirmed decision.
      await settle(5,{review:{...review,revision:2},replayed:false});
      await page.getByRole('alert').waitFor();
      assert.equal(await button('Повторить тот же запрос').count(),1);
      await button('Повторить тот же запрос').click();await wait(7);
      assert.deepEqual(await request(6),await request(5));
      await settle(6,null,'conflict');
      await page.getByText('Сервер не принял отправку.',{exact:false}).waitFor();
      assert.equal(await button('Повторить тот же запрос').count(),0);
      await button('Проверить актуальный список').click();
      await wait(8);
      const second={...first,revision:2,rows:first.rows.map(row=>({...row,quantity:3}))};
      await settle(7,{current:{recommendation:second,decisions:null}});
      await page.getByText('Редакция №2 · Ожидает решения клиента',{exact:true}).waitFor();
      assert.equal(await button('Согласовать позиции').count(),0);
      assert.equal(await button('Повторить тот же запрос').count(),0);
      page.once('dialog',dialog=>dialog.dismiss());
      await button('Сопоставить с актуальной редакцией').click();
      assert.equal(await button('Повторить тот же запрос').count(),0);
      page.once('dialog',dialog=>dialog.accept());
      await button('Сопоставить с актуальной редакцией').click();
      assert.ok(await button('Отправить решения клиента').isDisabled());
      for(const select of await page.getByLabel('Решение',{exact:true}).all())await select.selectOption('accept');
      await button('Отправить решения клиента').click();
      await wait(9);
      assert.equal((await request(8)).body.revision,2);
      await settle(8,{review:(await request(8)).body,replayed:false});
      await wait(10);await settle(9,{current:{recommendation:second,decisions:(await request(8)).body.rows}});
      await page.getByText('Редакция №2 · Решение клиента сохранено',{exact:true}).waitFor();
      assert.equal(await button('Согласовать позиции').count(),0);

      await button('Обновить').click();await wait(11);
      // Commit loading first so cleanup cannot pass through an incidental rerender.
      await page.getByText('Загружаем актуальный список…',{exact:true}).waitFor();
      await page.evaluate(()=>{
        window.__parts.token='other-session';
        // api.ts storage handling calls setToken (session-change) before external-change.
        window.dispatchEvent(new Event('traksos-auth-session-change'));
        window.dispatchEvent(new Event('traksos-auth-external-change'));
      });
      await settle(10,{current:{recommendation:{...second,rows:second.rows.map(row=>({...row,name:'PRIVATE OLD SESSION'}))},decisions:null}});
      await page.getByRole('region',{name:'Рекомендованные запчасти'}).waitFor({state:'detached'});
      assert.equal(await page.getByText('PRIVATE OLD SESSION').count(),0);
      assert.equal(await page.evaluate(()=>window.__parts.calls.length),11);
      // Switching to the completed order shows a compact, lazy, read-only record.
      const archive={...client,archived:true,accountId:randomUUID()};
      await page.evaluate(()=>{
        window.__copyQA={deny:false,values:[]};
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{
          if(window.__copyQA.deny)throw new DOMException('Denied','NotAllowedError');
          window.__copyQA.values.push(text);
        }}});
      });
      await setScope(archive);
      const opening=button('Рекомендации специалиста');
      await opening.waitFor();
      assert.equal(await opening.getAttribute('aria-expanded'),'false');
      assert.equal(await page.evaluate(()=>window.__parts.calls.length),11);
      await opening.press('Enter');await wait(12);
      assert.equal((await request(11)).path,base+'/history');
      assert.equal((await request(11)).method,'GET');
      await settle(11,{current:{recommendation:{...second,rows:second.rows.map(row=>({...row,article:'QA-ART-11'}))},decisions:null}});
      await page.getByText('Артикул: QA-ART-11',{exact:true}).first().waitFor();
      await page.getByText('Редакция №2 · Решение не сохранено',{exact:true}).waitFor();
      const archiveWarning=page.getByText('Список из завершённой заявки. Изменять позиции и решения нельзя. Этот список не подтверждает цену, наличие, применяемость, покупку или установку.',{exact:true});
      await archiveWarning.waitFor();
      assert.equal(await page.getByRole('textbox').count(),0);
      assert.equal(await button('Согласовать позиции').count(),0);
      assert.equal(await button('Составить список запчастей').count(),0);
      const copy=button('Скопировать артикул QA-ART-11').first();
      await copy.press('Enter');
      await page.getByText('Артикул скопирован.',{exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.__copyQA.values),['QA-ART-11']);
      assert.equal(await copy.evaluate(el=>document.activeElement===el),true);
      await page.evaluate(()=>{window.__copyQA.deny=true;});
      await copy.click();
      await page.getByText('Не удалось скопировать. Выделите артикул и скопируйте вручную.',{exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.__copyQA.values),['QA-ART-11']);
      assert.equal(await page.evaluate(()=>window.__parts.calls.length),12,'copy does not send anything');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      console.log('PASS archived recommendation copy, manual fallback, no write',width,height);
      // A saved customer decision in the archive is still not evidence of fit or purchase.
      await button('Обновить').click();await wait(13);
      assert.equal((await request(12)).path,base+'/history');
      assert.equal((await request(12)).method,'GET');
      await settle(12,{current:{recommendation:second,decisions:second.rows.map(row=>({id:row.id,decision:'accept'}))}});
      await page.getByText('Редакция №2 · Решение клиента сохранено',{exact:true}).waitFor();
      await page.getByText('Согласовано клиентом',{exact:true}).first().waitFor();
      await archiveWarning.waitFor();
      assert.equal(await button('Согласовать позиции').count(),0);
      await button('Обновить').click();await wait(14);
      await page.evaluate(()=>{window.__parts.token='archive-logout';window.dispatchEvent(new Event('traksos-auth-session-change'));});
      await settle(13,{current:{recommendation:{...second,rows:second.rows.map(row=>({...row,name:'STALE PRIVATE ARCHIVE'}))},decisions:null}});
      await opening.waitFor({state:'detached'});
      assert.equal(await page.getByText('STALE PRIVATE ARCHIVE').count(),0);
      assert.equal(await page.evaluate(()=>window.__parts.calls.length),14);

      assert.deepEqual(errors,[]);
      console.log('PASS recommendation panel/editor '+width+'px');
    }finally{await page.close();}
  }
}finally{await browser.close();}
