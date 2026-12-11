// Actual support thread + diagnostic panel, synthetic account/transport fixture.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const id='12345678-1234-4234-8234-123456789012';
const second='12345678-1234-4234-8234-123456789013';
const buildSha='a'.repeat(40);
const bundle=await build({
  stdin:{contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {TestContext} from './web/src/ui.tsx';
    import {SupportThread} from './web/src/screens/support.tsx';
    window.__mock={token:'A',calls:[],capability:undefined};
    function App(){
      const [identity,setIdentity]=useState({me:{id:'A'},mode:'client'});
      const [ticket,setTicket]=useState('${id}');
      window.__switch=(account,mode,ticket,capability,token)=>flushSync(()=>{
        if(window.__mock.token!==token)window.__mock.epoch=(window.__mock.epoch??0)+1;window.__mock.token=token;window.__mock.capability=capability;
        setIdentity({me:{id:account},mode});setTicket(ticket);
      });
      return <TestContext.Provider value={identity}><SupportThread id={ticket}/></TestContext.Provider>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `,resolveDir:process.cwd(),sourcefile:'support-thread-entry.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  define:{__TRAKSOS_BUILD_REV__:JSON.stringify(buildSha)},
  plugins:[{name:'support-fixture',setup(b){
    b.onResolve({filter:/./},a=>{
      if(a.path==='../api.ts')return {path:'api',namespace:'fixture'};
      if(a.path==='../native.ts')return {path:'native',namespace:'fixture'};
      if(a.path==='../ui.tsx'||a.path==='./web/src/ui.tsx')return {path:'ui',namespace:'fixture'};
    });
    b.onLoad({filter:/./,namespace:'fixture'},a=>({loader:'jsx',resolveDir:process.cwd(),
      contents:a.path==='native'?'export const native={isApp:false};':a.path==='api'?`
        export class ApiError extends Error {constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}
        export const getToken=()=>window.__mock.token;
        export const getSessionEpoch=()=>window.__mock.epoch??0;
        const request=(method,path,body)=>new Promise((resolve,reject)=>window.__mock.calls.push({method,path,body,token:getToken(),resolve,reject}));
        export const get=path=>path.endsWith('/diagnostic')?request('GET',path):Promise.resolve({
          id:path.split('/').pop(),number:42,topic:'Не работает приложение',status:'open',
          createdAt:'2026-11-30T04:00:00Z',messages:[{id:1,sender_id:'A',body:'Synthetic report'}],
          diagnosticCapability:window.__mock.capability,
        });
        export const post=(path,body)=>request('POST',path,body);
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
        export const useAction=()=>({busy:false,run:fn=>fn()});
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
    const page=await browser.newPage({viewport:{width,height:844},locale:'ru-RU'});
    const errors=[],network=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async r=>{network.push(r.request().url());await r.abort()});
    try{
      await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      const heading=page.getByRole('heading',{name:'№42 · Не работает приложение'});
      const panel=page.getByText('Технические сведения обращения',{exact:true});
      const read=page.getByRole('button',{name:/Проверить технические сведения|Обновить технические сведения/});
      const count=n=>page.waitForFunction(n=>window.__mock.calls.length===n,n);
      const call=i=>page.evaluate(i=>{const {path,method,body,token}=window.__mock.calls[i];return {path,method,body,token}},i);
      const resolve=(i,value)=>page.evaluate(({i,value})=>window.__mock.calls[i].resolve(value),{i,value});
      const reject=i=>page.evaluate(i=>window.__mock.calls[i].reject(new Error('synthetic timeout')),i);
      const change=(account,mode,ticket,capability,token)=>page.evaluate(args=>window.__switch(...args),[account,mode,ticket,capability,token]);
      await heading.waitFor();
      assert.equal(await panel.count(),0);
      assert.equal(await page.getByLabel('Сообщение поддержке').count(),1);
      await count(0);
      await change('B','client',id,{read:true,attach:true},'B');
      await panel.waitFor();await count(0);
      await read.click();await count(1);
      assert.deepEqual(await call(0),{method:'GET',path:'/api/support/'+id+'/diagnostic',body:undefined,token:'B'});
      await resolve(0,{context:null,attachedAt:null});
      await page.getByText('Технические сведения не прикреплены.',{exact:true}).waitFor();
      await page.getByLabel('Тип проблемы').selectOption('network');
      await page.getByRole('button',{name:'Подготовить технические сведения'}).click();
      const consent=page.getByRole('checkbox',{name:'Приложить указанные технические сведения'});
      const send=page.getByRole('button',{name:'Отправить технические сведения',exact:true});
      assert.equal(await consent.isChecked(),false);assert.equal(await send.isDisabled(),true);
      await consent.check();await send.click();await count(2);
      const first=await call(1);
      assert.equal(first.method,'POST');assert.equal(first.token,'B');assert.equal(first.path,'/api/support/'+id+'/diagnostic');
      assert.deepEqual(first.body,{consent:true,screen:'support',platform:'web',buildSha,capturedAt:first.body.capturedAt,category:'network'});
      assert.equal(new Date(first.body.capturedAt).toISOString(),first.body.capturedAt);
      await reject(1);
      const retry=page.getByRole('button',{name:'Повторить отправку сведений'});
      await retry.waitFor();await consent.uncheck();assert.equal(await retry.isDisabled(),true);
      await consent.check();await retry.click();await count(3);assert.deepEqual(await call(2),first);
      await resolve(2,{attached:true,replayed:true});
      await page.getByText('Сведения прикреплены пользователем. Причина сбоя не подтверждена.',{exact:true}).waitFor();
      assert.equal(await consent.count(),0);
      // Old read must not paint the next account or ticket.
      await read.click();await count(4);
      await change('C','client',second,{read:true,attach:true},'C');
      await read.waitFor();
      const {consent:ignored,...stored}=first.body;
      await resolve(3,{context:{...stored,provenance:'user_reported'},attachedAt:'2026-11-30T04:00:00Z'});
      await read.click();await count(5);
      assert.equal((await call(4)).path,'/api/support/'+second+'/diagnostic');
      await resolve(4,{context:null,attachedAt:null});
      await page.getByText('Технические сведения не прикреплены.',{exact:true}).waitFor();
      assert.equal(await page.getByText(buildSha,{exact:true}).count(),0);
      // Staff read-only and moderator hidden, even with fixture capability.
      await change('D','admin',id,{read:true,attach:false},'D');
      await read.click();await count(6);
      await resolve(5,{context:{...stored,provenance:'user_reported'},attachedAt:'2026-11-30T04:00:00Z'});
      await page.getByText(buildSha,{exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Подготовить технические сведения'}).count(),0);
      await change('E','moderator',id,{read:true,attach:false},'E');
      await heading.waitFor();assert.equal(await panel.count(),0);
      assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
    }finally{await page.close();}
  }
}finally{await browser.close();}
console.log('Support thread diagnostic desktop/mobile fixture passed');
