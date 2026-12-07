// Standalone browser regression with synthetic transport, no real accounts or orders.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const bundle=await build({
  stdin:{contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {TestContext} from './web/src/ui.tsx';
    import {MasterWorkTemplates} from './web/src/screens/masterWorkTemplates.tsx';
    window.__mock={token:'synthetic-A',calls:[]};
    function App(){
      const [identity,setIdentity]=useState({me:{id:'A',roles:['master'],performer:{kind:'master'},masterWorkTemplatesEnabled:true},mode:'performer'});
      window.__identity=(me,mode,token)=>flushSync(()=>{window.__mock.token=token;setIdentity({me,mode});});
      return <TestContext.Provider value={identity}><MasterWorkTemplates/></TestContext.Provider>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `,resolveDir:process.cwd(),sourcefile:'template-entry.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'synthetic-template-transport',setup(b){
    b.onResolve({filter:/./},a=>{
      if(a.path==='../api.ts')return {path:'api',namespace:'synthetic'};
      if(a.path==='../ui.tsx'||a.path==='./web/src/ui.tsx')return {path:'ui',namespace:'synthetic'};
    });
    b.onLoad({filter:/./,namespace:'synthetic'},a=>({resolveDir:process.cwd(),loader:'js',
      contents:a.path==='api'?`
        export class ApiError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}
        export const getToken=()=>window.__mock.token;
        const req=(method,path,body)=>new Promise((resolve,reject)=>window.__mock.calls.push({method,path,body,resolve,reject}));
        export const get=p=>req('GET',p);
        export const post=(p,b)=>req('POST',p,b);
        export const put=(p,b)=>req('PUT',p,b);
      `:`import {createContext,useContext} from 'react';
        export const TestContext=createContext(null);
        export const useMe=()=>useContext(TestContext);`}));
  }}]
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const calls=n=>page.waitForFunction(n=>window.__mock.calls.length===n,n);
  const resolve=(index,data)=>page.evaluate(({index,data})=>window.__mock.calls[index].resolve(data),{index,data});
  const call=i=>page.evaluate(i=>{const {method,path,body}=window.__mock.calls[i];return {method,path,body};},i);
  const load=page.getByRole('button',{name:'Загрузить шаблоны'});
  await load.waitFor();assert.equal(await page.evaluate(()=>window.__mock.calls.length),0);
  await load.click();await calls(1);await resolve(0,[]);
  await page.getByText('Активных шаблонов нет.').waitFor();
  await page.getByLabel('Название',{exact:true}).fill('Проверка электрики');
  await page.getByLabel('Количество',{exact:true}).fill('1,25');
  await page.getByLabel('Справочная цена за единицу, ₽ (необязательно)').fill('0,01');
  await page.getByRole('button',{name:'Сохранить шаблон'}).click();await calls(2);
  const first=await call(1);
  assert.equal(first.method,'POST');
  assert.deepEqual(first.body.draft,{title:'Проверка электрики',unit:'работа',quantityMilli:1250,referenceUnitPriceKopecks:1});
  await page.evaluate(()=>window.__mock.calls[1].reject(new Error('lost response')));
  const retry=page.getByRole('button',{name:'Повторить тот же запрос'});
  await retry.waitFor();assert.equal(await page.getByLabel('Название',{exact:true}).isDisabled(),true);
  await retry.click();await calls(3);assert.deepEqual(await call(2),first);
  const item={...first.body.draft,templateId:first.body.templateId,revision:1,archived:false,createdAt:'2026-11-29T10:00:00.000Z'};
  await resolve(2,{revision:item,replayed:true});await calls(4);await resolve(3,[item]);
  await page.getByRole('button',{name:'Редактировать Проверка электрики'}).click();
  await page.getByLabel('Количество',{exact:true}).fill('2');
  await page.getByRole('button',{name:'Сохранить шаблон'}).click();await calls(5);
  const edit=await call(4);assert.equal(edit.method,'PUT');assert.equal(edit.body.expectedRevision,1);
  const second={...item,quantityMilli:2000,revision:2};
  await resolve(4,{revision:second,replayed:false});await calls(6);await resolve(5,[second]);
  await page.getByRole('button',{name:'История Проверка электрики'}).click();await calls(7);
  await resolve(6,{items:[second,item],nextBefore:null});
  await page.getByText('Версия 1',{exact:true}).waitFor();
  await page.getByRole('button',{name:'В архив Проверка электрики'}).click();
  await page.getByRole('button',{name:'Подтвердить архивирование'}).click();await calls(8);
  assert.equal((await call(7)).body.expectedRevision,2);
  await resolve(7,{revision:{...second,revision:3,archived:true},replayed:false});
  await calls(9);await resolve(8,[]);await page.getByText('Активных шаблонов нет.').waitFor();
  const archived=page.getByRole('button',{name:'Загрузить архив'});
  const archivedItem={...second,revision:3,archived:true};
  await archived.click();await calls(10);
  assert.equal((await call(9)).path,'/api/master/work-templates/archive');
  await resolve(9,{items:[archivedItem],nextAfter:archivedItem.templateId});
  const archiveRegion=page.getByRole('region',{name:'Архив шаблонов'});
  await archiveRegion.getByRole('button',{name:'История архивного шаблона Проверка электрики'}).click();
  await calls(11);await resolve(10,{items:[archivedItem,second,item],nextBefore:null});
  await page.getByText('Версия 3 · архив',{exact:true}).waitFor();
  assert.equal(await archiveRegion.getByRole('button',{name:/Редактировать/}).count(),0);
  await archiveRegion.getByRole('button',{name:'Следующая страница архива'}).click();
  await calls(12);
  assert.equal((await call(11)).path,'/api/master/work-templates/archive?afterTemplateId='+archivedItem.templateId);
  await resolve(11,{items:[],nextAfter:null});
  await page.getByText('Архивных шаблонов на этой странице нет.').waitFor();
  await archived.click();await calls(13);await resolve(12,{items:[second],nextAfter:null});
  await page.getByRole('alert').waitFor();
  assert.equal(await archiveRegion.count(),0);
  await archived.click();await calls(14);
  await page.evaluate(()=>window.__identity({id:'B',roles:['master'],performer:{kind:'master'},masterWorkTemplatesEnabled:true},'performer','synthetic-B'));
  await resolve(13,{items:[archivedItem],nextAfter:null});
  await load.waitFor();
  assert.equal(await archiveRegion.count(),0);
  assert.equal(await page.getByRole('button',{name:'Редактировать Проверка электрики'}).count(),0);
  await load.click();await calls(15);await resolve(14,[{...item,quantityMilli:'wrong'}]);
  await page.getByRole('alert').waitFor();
  assert.equal(await page.getByRole('button',{name:'Сохранить шаблон'}).count(),0);
  await page.evaluate(()=>window.__identity({id:'B',roles:['master'],performer:{kind:'master'}},'performer','synthetic-B'));
  assert.equal(await page.getByRole('region',{name:'Личные шаблоны работ'}).count(),0);
  await page.evaluate(()=>window.__identity({id:'B',roles:['client']},'client','synthetic-C'));
  assert.equal(await page.getByRole('region',{name:'Личные шаблоны работ'}).count(),0);
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
