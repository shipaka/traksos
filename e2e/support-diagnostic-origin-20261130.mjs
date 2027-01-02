// Actual support form and thread with synthetic transport; no production requests.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const id='12345678-1234-4234-8234-123456789012';
const sha='a'.repeat(40);
const bundle=await build({
  stdin:{contents:`
    import React,{useState,useEffect} from 'react';
    import {createRoot} from 'react-dom/client';
    import {TestContext} from './web/src/ui.tsx';
    import {SupportNew,SupportThread} from './web/src/screens/support.tsx';
    function App(){
      const [hash,setHash]=useState(location.hash);
      useEffect(()=>{const update=()=>setHash(location.hash);addEventListener('hashchange',update);return()=>removeEventListener('hashchange',update)},[]);
      return <TestContext.Provider value={{me:{id:'synthetic'},mode:'client'}}>
        {hash.startsWith('#/support/new')?<SupportNew/>:<SupportThread id={hash.split('?')[0].split('/').pop()}/>}
      </TestContext.Provider>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `,resolveDir:process.cwd(),sourcefile:'support-origin-entry.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  define:{__TRAKSOS_BUILD_REV__:JSON.stringify(sha)},
  plugins:[{name:'support-origin-fixture',setup(b){
    b.onResolve({filter:/./},a=>{
      if(a.path==='../api.ts')return {path:'api',namespace:'fixture'};
      if(a.path==='../native.ts')return {path:'native',namespace:'fixture'};
      if(a.path==='../ui.tsx'||a.path==='./web/src/ui.tsx')return {path:'ui',namespace:'fixture'};
    });
    b.onLoad({filter:/./,namespace:'fixture'},a=>({loader:'jsx',resolveDir:process.cwd(),
      contents:a.path==='native'?'export const native={isApp:false};':a.path==='api'?`
        export class ApiError extends Error {constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}
        export const getToken=()=> 'synthetic-token';
        export const getSessionEpoch=()=>0;
        export const get=async path=>{
          window.mock.calls.push({method:'GET',path});
          if(path==='/api/support/topics')return ['Не работает приложение','Другое'];
          if(path==='/api/support/technical-capability')return {enabled:window.mock.enabled};
          if(path.endsWith('/diagnostic'))return {context:null,attachedAt:null};
          return {number:42,topic:'Не работает приложение',status:'open',createdAt:'2026-11-30T04:00:00Z',
            messages:[],diagnosticCapability:window.mock.enabled?{read:true,attach:true}:undefined};
        };
        export const post=async(path,body)=>{
          window.mock.calls.push({method:'POST',path,body});
          if(window.mock.malformedFirst&&path==='/api/support/technical-report'&&window.mock.calls.filter(c=>c.method==='POST').length===1)return {};
          return path.endsWith('/diagnostic')?{attached:true,replayed:false}:{id:'${id}'};
        };
        export const fmtTime=x=>x,fmtPhone=x=>x,rub=x=>String(x),onEvent=()=>()=>{};
      `:`
        import React,{createContext,useContext,useEffect,useState} from 'react';
        export const TestContext=createContext(null);
        export const useMe=()=>useContext(TestContext);
        export function useLoad(fn,deps){
          const [data,setData]=useState(null);
          useEffect(()=>{let live=true;fn().then(v=>{if(live)setData(v)});return()=>{live=false}},deps);
          return {data,error:null,reload:async()=>setData(await fn())};
        }
        export function useAction(){const [busy,setBusy]=useState(false);return {busy,run:async(fn,okText='Готово')=>{setBusy(true);try{const result=await fn();if(okText)(window.__fixtureToasts??=[]).push(okText);return result}finally{setBusy(false)}}}}
        export const Loading=()=> <span>Загрузка</span>;
        export const Back=()=> <a href="#/support">Назад</a>;
        export const go=()=>{};
        export const useToast=()=>value=>{(window.__fixtureToasts??=[]).push(value);};
      `}));
  }}]
});
const browser=await chromium.launch();
try{
  for(const width of [390,1440]){
    for(const scenario of [
      {query:'diagnosticOrigin=order_detail',enabled:true,origin:'order_detail'},
      {query:'diagnosticOrigin=orders&token=private-fixture',enabled:true,origin:null},
      {query:'diagnosticOrigin=garage',enabled:false,origin:'garage'},
      {query:'diagnosticOrigin=order_detail',enabled:true,origin:'order_detail',malformedFirst:true},
    ]){
      const page=await browser.newPage({viewport:{width,height:844},locale:'ru-RU'});
      const errors=[],unexpected=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',r=>{
        if(r.request().url()==='http://localhost:8766/')return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ru"><body><div id="root"></div></body></html>'});
        unexpected.push(r.request().url());return r.abort();
      });
      try{
        await page.goto('http://localhost:8766/#/support/new?'+scenario.query);
        await page.evaluate(s=>{window.mock={calls:[],enabled:s.enabled,malformedFirst:!!s.malformedFirst};window.__fixtureToasts=[];},scenario);
        await page.addScriptTag({content:bundle.outputFiles[0].text});
        const topic=page.getByRole('button',{name:'Не работает приложение',exact:true});
        await topic.waitFor();
        assert.equal(await topic.getAttribute('aria-pressed'),scenario.origin?'true':'false');
        if(!scenario.origin)await topic.click();
        const description=page.getByRole('textbox',{name:'Описание проблемы'});
        await description.fill('Synthetic technical issue');
        const noAuto=page.getByText('Технические сведения не прикрепляются автоматически.',{exact:true});
        const later=page.getByText('Если функция доступна в созданном обращении, сведения можно отдельно просмотреть и разрешить их отправку.',{exact:true});
        const unavailable=page.getByText('Сейчас технические сведения недоступны; описание можно отправить без них.',{exact:true});
        const disclosure=scenario.enabled?later:unavailable,otherDisclosure=scenario.enabled?unavailable:later;
        const assertDisclosure=async()=>{
          await noAuto.waitFor();await disclosure.waitFor();
          assert.equal(await otherDisclosure.count(),0);
          assert.equal(await page.getByRole('checkbox').count(),0);
          assert.equal(await description.inputValue(),'Synthetic technical issue');
          assert.equal(await page.evaluate(()=>window.mock.calls.filter(c=>c.method==='POST').length),0);
        };
        await assertDisclosure();
        await page.getByRole('button',{name:'Другое',exact:true}).click();
        await noAuto.waitFor({state:'hidden'});
        assert.equal(await later.count(),0);assert.equal(await unavailable.count(),0);
        assert.equal(await description.inputValue(),'Synthetic technical issue');
        await topic.click();await assertDisclosure();
        console.log('PASS support technical disclosure before submit',width,scenario.enabled,scenario.query,!!scenario.malformedFirst);
        assert.equal(await page.evaluate(()=>window.mock.calls.filter(c=>c.method==='POST').length),0);
        await page.getByRole('button',{name:'Отправить',exact:true}).click();
        const receipts=()=>page.evaluate(()=>window.__fixtureToasts.filter(x=>x==='Обращение зарегистрировано').length);
        if(scenario.malformedFirst){
          await page.getByText(/^Ответ не подтверждён\./).waitFor();
          assert.equal(await receipts(),0,'malformed acknowledgement must not show success');
          const first=await page.evaluate(()=>window.mock.calls.filter(c=>c.method==='POST'));
          assert.equal(first.length,1);assert.equal(first[0].path,'/api/support/technical-report');
          assert.deepEqual(Object.keys(first[0].body).sort(),['reportKey','text']);
          assert.match(first[0].body.reportKey,/^[0-9a-f-]{36}$/);
          await page.getByRole('button',{name:'Повторить отправку',exact:true}).click();
          await page.waitForFunction(id=>location.hash==='#/support/'+id+'?diagnosticOrigin=order_detail',id);
          assert.deepEqual(await page.evaluate(()=>window.mock.calls.filter(c=>c.method==='POST')),[first[0],first[0]]);
          assert.equal(await receipts(),1,'validated retry shows exactly one success');
          assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
          console.log('PASS support acknowledgement and identical retry',width);
          continue;
        }
        await page.waitForFunction(id=>location.hash.startsWith('#/support/'+id),id);
        assert.equal(await receipts(),1,'validated acknowledgement shows success');
        const expectedHash='#/support/'+id+(scenario.enabled&&scenario.origin?'?diagnosticOrigin='+scenario.origin:'');
        assert.equal(await page.evaluate(()=>location.hash),expectedHash);
        const posts=()=>page.evaluate(()=>window.mock.calls.filter(c=>c.method==='POST'));
        const initial=await posts();
        assert.equal(initial.length,1);
        if(scenario.enabled){
          assert.equal(initial[0].path,'/api/support/technical-report');
          assert.deepEqual(Object.keys(initial[0].body).sort(),['reportKey','text']);
          assert.match(initial[0].body.reportKey,/^[0-9a-f-]{36}$/);
          await page.getByRole('button',{name:'Проверить технические сведения'}).click();
          await page.getByText('Технические сведения не прикреплены.',{exact:true}).waitFor();
          await page.getByRole('button',{name:'Подготовить технические сведения'}).click();
          const consent=page.getByRole('checkbox',{name:'Приложить указанные технические сведения'});
          const send=page.getByRole('button',{name:'Отправить технические сведения',exact:true});
          assert.equal(await consent.isChecked(),false);
          assert.equal(await send.isDisabled(),true);
          assert.equal((await posts()).length,1);
          await consent.check();await send.click();
          await page.getByText('Сведения прикреплены пользователем. Причина сбоя не подтверждена.',{exact:true}).waitFor();
          const result=await posts();
          assert.equal(result.length,2);
          assert.equal(result[1].path,'/api/support/'+id+'/diagnostic');
          assert.deepEqual(result[1].body,{consent:true,screen:scenario.origin??'support',platform:'web',buildSha:sha,capturedAt:result[1].body.capturedAt,category:'other'});
          assert.equal(new Date(result[1].body.capturedAt).toISOString(),result[1].body.capturedAt);
        }else{
          assert.equal(initial[0].path,'/api/support');
          assert.deepEqual(initial[0].body,{topic:'Не работает приложение',text:'Synthetic technical issue'});
          await page.getByRole('heading',{name:'№42 · Не работает приложение'}).waitFor();
          assert.equal(await page.getByText('Технические сведения обращения',{exact:true}).count(),0);
        }
        assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
      }finally{await page.close();}
    }
  }
}finally{await browser.close();}
console.log('Support origin handoff desktop/mobile synthetic fixture passed');
