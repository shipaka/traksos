// TECHBASE-REPAIR-20261124: real React components, isolated synthetic network.
// No production API, user data, orders, source documents or bank calls.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';

const stubs={
  '../api.ts':`
    export class ApiError extends Error{constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}
    export function getToken(){return window.__techMock.token;}
    export function getSessionEpoch(){return window.__techMock.epoch;}
    const listeners=new Set();
    export function onEvent(listener){listeners.add(listener);return ()=>listeners.delete(listener);}
    export function get(path){
      const m=window.__techMock;
      m.calls.push({method:'GET',path});
      return new Promise((resolve,reject)=>m.pending.push({method:'GET',path,resolve,reject,rejectApi:(status,code,message)=>reject(new ApiError(status,code,message))}));
    }
    export function post(path,body){
      const m=window.__techMock;
      m.calls.push({method:'POST',path,body});
      return new Promise((resolve,reject)=>m.pending.push({method:'POST',path,body,resolve,reject,rejectApi:(status,code,message)=>reject(new ApiError(status,code,message))}));
    }
  `,
  '../ui.tsx':`
    import {createContext,useContext} from 'react';
    export const TestContext=createContext({me:null});
    export const useMe=()=>useContext(TestContext);
    export function Back({to}){return <a href={'#/'+to}>Назад</a>}
  `,
  './web/src/ui.tsx':`
    import {createContext,useContext} from 'react';
    export const TestContext=createContext({me:null});
    export const useMe=()=>useContext(TestContext);
    export function Back({to}){return <a href={'#/'+to}>Назад</a>}
  `,
};
const bundle=await build({
  stdin:{
    contents:`
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {TestContext} from './web/src/ui.tsx';
      import {TechBase} from './web/src/screens/techbase.tsx';
      import {RepairCases,TechnicalCasesReview} from './web/src/screens/technicalCases.tsx';
      window.__techMock={calls:[],pending:[],token:'fixture-owner-A',epoch:0};
      function App(){
        const [view,setView]=useState('techbase');
        const [me,setMe]=useState({id:'owner-A',roles:['client'],performer:null});
        window.__setTechView=setView;
        window.__setTechMe=next=>{
          const m=window.__techMock,token=next?.id?'fixture-'+next.id:null;
          if(m.token!==token){
            m.token=token;m.epoch++;
            window.dispatchEvent(new Event('traksos-auth-session-change'));
          }
          setMe(next);
        };
        return <TestContext.Provider value={{me}}>
          {view==='techbase'?<TechBase audience="driver"/>:
            view==='repair'?<RepairCases/>:<TechnicalCasesReview/>}
        </TestContext.Provider>;
      }
      createRoot(document.getElementById('root')).render(<App/>);
    `,
    resolveDir:process.cwd(),sourcefile:'techbase-repair-entry.tsx',loader:'tsx',
  },
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{
    name:'isolate-techbase-requests',
    setup(b){
      b.onResolve({filter:/./},args=>{
        // Reuse ONE React Context instance across entry + both real screens.
        if(args.path==='../ui.tsx'||args.path==='./web/src/ui.tsx')
          return {path:'shared-ui',namespace:'tech-stub'};
        if(Object.hasOwn(stubs,args.path))return {path:args.path,namespace:'tech-stub'};
      });
      b.onLoad({filter:/./,namespace:'tech-stub'},args=>({
        resolveDir:process.cwd(),
        contents:args.path==='shared-ui'?stubs['../ui.tsx']:stubs[args.path],
        loader:args.path==='shared-ui'||args.path.endsWith('.tsx')?'tsx':'js',
      }));
    },
  }],
});

const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
  ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage']} : {});
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
const doc=(title,make)=>({
  id:title,title,audience:'driver',kind:'truck',vehicleMake:make,
  models:[],componentMake:null,system:'Электрика',type:'maintenance',
  language:'ru',source:'Synthetic local CI',url:'https://example.org/manual',
  access:'open',applicability:'brand',warning:'Сверьте применимость',reviewedOn:'2026-01-01',
});
const caseFile=(id,make)=>({
  id,make,model:'R450',production_year:2021,ecu:'EBS',code:'123',
  symptoms:'Неисправен тестовый агрегат в синтетическом кейсе',
  checks_performed:'Проверена синтетическая цепь без реального грузовика',
  verified_fix:'В тестовом примере выполнена замена компонента',
  provenance_note:'Только синтетический CI',created_at:'2026-01-01',
});
try{
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  await page.addStyleTag({content:'*{box-sizing:border-box} body{margin:8px} .grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px} .stack{display:flex;flex-direction:column;gap:8px} .between{display:flex;justify-content:space-between;align-items:center;gap:8px} .card{padding:10px} .btn{display:inline-flex;align-items:center;justify-content:center}'});
  await page.addStyleTag({content:await readFile('web/src/techbase.css','utf8')});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const pending=async(method,path,count)=>{
    await page.waitForFunction(({method,path,count})=>
      window.__techMock.pending.filter(p=>p.method===method&&p.path===path).length>=count,
      {method,path,count});
  };
  const settle=async(method,path,index,kind,value)=>{
    await page.evaluate(({method,path,index,kind,value})=>{
      const x=window.__techMock.pending.filter(p=>p.method===method&&p.path===path)[index];
      if(!x)throw Error('Missing synthetic request '+method+' '+path+' #'+index);
      if(kind==='rejectApi')x.rejectApi(value.status,value.code,value.message);
      else x[kind](kind==='reject'?new Error(value):value);
    },{method,path,index,kind,value});
  };
  const catalog='/api/techbase?audience=driver';
  const garage='/api/vehicles';
  await pending('GET',catalog,1);await pending('GET',garage,1);
  await settle('GET',catalog,0,'reject','offline catalog');
  await settle('GET',garage,0,'reject','offline garage');
  await page.getByRole('button',{name:'Повторить загрузку каталога'}).waitFor();
  await page.getByRole('button',{name:'Повторить загрузку гаража'}).waitFor();
  await page.getByRole('button',{name:'Повторить загрузку каталога'}).click();
  await page.getByRole('button',{name:'Повторить загрузку гаража'}).click();
  await pending('GET',catalog,2);await pending('GET',garage,2);
  await settle('GET',catalog,1,'resolve',{audiences:['driver','master'],documents:[{...doc('Документ владельца A','Scania'),source:'SyntheticLocalManufacturerReferenceWithVeryLongUnbrokenIdentifier01234567890123456789012345678901234567890123456789'},{...doc('Другое руководство Scania','Scania'),url:'https://example.org/other-manual'},{...doc('Renault 2022+','Renault'),models:['T'],modelYearFrom:2022,source:'Вторичный справочник'},{...doc('Carrier отдельно',''),kind:'component',vehicleMake:null,componentMake:'Carrier',system:'Рефрижератор',source:'Публичная копия руководства'}]});
  await settle('GET',garage,1,'resolve',[{id:'vehicle-A',brand:'Scania',model:'R450',year:2021,plate:'А111АА'}]);
  ensure(await page.locator('.techbase-system[open]').count()===0,'Long catalog should initially be collapsed');
  await page.locator('.techbase-system summary').filter({hasText:'Электрика'}).click();
  await page.getByRole('heading',{name:'Документ владельца A'}).waitFor();
  for (const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]) {
    await page.setViewportSize({width,height});
    for (const [title,url] of [['Документ владельца A','https://example.org/manual'],['Другое руководство Scania','https://example.org/other-manual']]) {
      const link=page.getByRole('link',{name:'Открыть источник: '+title,exact:true});
      await link.waitFor();
      ensure(await link.getAttribute('href')===url && await link.getAttribute('target')==='_blank' &&
        (await link.getAttribute('rel')).split(/\s+/).includes('noopener'),'Wrong source link: '+title+' '+width);
      ensure((await link.innerText()).trim()==='Открыть источник ↗','Changed visible source caption '+width);
    }
  }
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    const report=await page.locator('.techbase-page').evaluate(el=>{
      const root=el.getBoundingClientRect();
      const targets=[...el.querySelectorAll('.techbase-hero-actions a,.techbase-section-nav button,.techbase-filter .field,.techbase-document .btn')].filter(node=>node.getClientRects().length>0).map(node=>{
        const r=node.getBoundingClientRect();return {left:r.left,right:r.right,height:r.height};
      });
      const doc=[...el.querySelectorAll('.techbase-document')].find(node=>node.getClientRects().length>0);
      return {width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,rootLeft:root.left,rootRight:root.right,targets,docWidth:doc.clientWidth,docScroll:doc.scrollWidth};
    });
    ensure(report.targets.length>=6&&report.scroll<=report.width+1&&report.docScroll<=report.docWidth+1&&report.targets.every(t=>t.height>=44&&t.left>=report.rootLeft-1&&t.right<=report.rootRight+1), 'TechBase compact controls overflow or too small '+width+' '+JSON.stringify(report));
  }
  await page.getByRole('button',{name:'По модели',exact:true}).click();
  await page.getByLabel('Марка техники',{exact:true}).fill('Скания');
  await page.getByRole('heading',{name:'Документ владельца A'}).waitFor();
  ensure(await page.getByRole('heading',{name:'Carrier отдельно'}).count()===0,'Independent aggregate shown as selected vehicle');
  await page.getByLabel('Марка техники',{exact:true}).fill('Renault');
  await page.getByRole('region',{name:'Поиск технических материалов'}).getByLabel('Модель',{exact:true}).fill('T');
  await page.getByRole('region',{name:'Поиск технических материалов'}).getByLabel('Год выпуска',{exact:true}).fill('2020');
  await page.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false}).waitFor();
  await page.getByRole('region',{name:'Поиск технических материалов'}).getByLabel('Год выпуска',{exact:true}).fill('2023');
  await page.getByRole('heading',{name:'Renault 2022+'}).waitFor();
  await page.getByRole('link',{name:/Открыть сторонний справочник/}).waitFor();
  await page.getByRole('button',{name:'Отдельные агрегаты',exact:true}).click();
  await page.getByRole('heading',{name:'Carrier отдельно'}).waitFor();
  await page.getByRole('link',{name:/Открыть стороннюю копию/}).waitFor();
  await page.getByRole('button',{name:'Сбросить фильтры',exact:true}).click();
  await page.getByRole('option',{name:/А111АА/}).waitFor({state:'attached'});
  await page.getByRole('combobox',{name:'Машина из моего гаража'}).selectOption('vehicle-A');
  ensure(await page.getByRole('combobox',{name:'Машина из моего гаража'}).inputValue()==='vehicle-A','Garage vehicle A cannot be selected');

  const materialsButton=page.getByRole('button',{name:'Материалы',exact:true});
  const plainCodesButton=page.getByRole('button',{name:'Коды',exact:true});
  const selectedVehicleCodes=page.getByRole('button',{name:'Коды для выбранной техники',exact:true});
  const vehicleFilter=page.getByRole('checkbox',{name:'Поиск по модели техники'});
  const codeField=page.getByRole('textbox',{name:'Код ошибки'});
  const codeButton=page.getByRole('button',{name:'Найти расшифровку'});
  const snapshots=()=>page.evaluate(()=>window.__techMock.calls.filter(c=>c.path.startsWith('/api/techbase/dtc?')).length);
  const results=(total,title)=>({records:title?[{
    id:'synthetic',revision:'1',protocol:'TEST',make:'Scania',ecu:'TEST',
    code:'TEST',title_ru:title,title_en:title,source_url:'https://example.org/synthetic',applicability:[],
  }]:[],page:1,total,unfilteredTotal:total,groups:[],hasMore:false});
  for (const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]) {
    await page.setViewportSize({width,height});
    const code='FLEX-'+width;
    await selectedVehicleCodes.press('Enter');
    await vehicleFilter.uncheck();
    await codeField.fill(code);
    await codeButton.press('Enter');
    const generic='/api/techbase/dtc?audience=driver&code='+code+'&page=1';
    await pending('GET',generic,1);
    if (width!==568) {
      await settle('GET',generic,0,'resolve',results(1,'Общий результат '+width));
      await page.getByRole('heading',{name:'TEST — Общий результат '+width}).waitFor();
    }
    const oldCount=await snapshots();
    await materialsButton.press('Enter');
    await plainCodesButton.press('Enter');
    ensure(!await vehicleFilter.isChecked(),'Ordinary Codes tab silently changed generic search: '+width);
    await materialsButton.press('Enter');
    await selectedVehicleCodes.press('Enter');
    ensure(await vehicleFilter.isChecked(),'Explicit chosen-vehicle CTA did not restore model filter: '+width);
    ensure(await codeField.inputValue()===code,'Explicit CTA discarded code draft: '+width);
    ensure(await page.getByRole('heading',{name:'TEST — Общий результат '+width}).count()===0,'Generic result displayed under selected vehicle: '+width);
    ensure(await page.getByRole('combobox',{name:'Марка',exact:true}).inputValue()==='Scania' &&
      await page.getByRole('combobox',{name:'Модель',exact:true}).inputValue()==='R450' &&
      await page.getByRole('textbox',{name:'Год выпуска',exact:true}).inputValue()==='2021','Selected context lost: '+width);
    ensure(await snapshots()===oldCount,'Explicit CTA submitted a request without consent: '+width);
    if (width===568) {
      await settle('GET',generic,0,'resolve',results(1,'Общий результат '+width));
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      ensure(await page.getByRole('heading',{name:'TEST — Общий результат '+width}).count()===0,'Late generic result overwritten scoped draft: '+width);
    }
    await codeButton.press('Enter');
    const scoped='/api/techbase/dtc?audience=driver&code='+code+'&kind=truck&make=Scania&model=R450&year=2021&page=1';
    await pending('GET',scoped,1);
    await settle('GET',scoped,0,'resolve',results(1,'Результат по технике '+width));
    await page.getByRole('heading',{name:'TEST — Результат по технике '+width}).waitFor();
    await materialsButton.press('Enter');
    console.log('PASS: selected-vehicle scope and accessible material names '+width+'×'+height);
  }
  // WEB-01/02/04/05/06/07/11: visible navigation, independent aggregate scope,
  // aliases, explicit year and a query snapshot rather than stale code cards.
  const selectedCodes=page.getByRole('button',{name:'Коды для выбранной техники',exact:true});
  await selectedCodes.focus();await selectedCodes.press('Enter');
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Поиск кодов для техники');
  ensure(await page.getByRole('textbox',{name:'Год выпуска'}).inputValue()==='2021','Garage year not carried into code search');
  await page.getByRole('textbox',{name:'Код ошибки'}).fill('P0087');
  await page.getByRole('button',{name:'Найти расшифровку'}).click();
  const dtc='/api/techbase/dtc?audience=driver&code=P0087&kind=truck&make=Scania&model=R450&year=2021&page=1';
  await pending('GET',dtc,1);
  await settle('GET',dtc,0,'resolve',{records:[],total:0,page:1,unfilteredTotal:0,groups:[],hasMore:false});
  await page.getByText('Найдено: 0').waitFor();
  await page.getByRole('textbox',{name:'Код ошибки'}).fill('P0101');
  ensure(await page.getByText('Найдено: 0').count()===0,'Old result presented for edited code');
  await page.getByRole('button',{name:'Материалы',exact:true}).click();

  // A signed-in account change must clear old owner plates and old catalog
  // while the new authenticated reads are pending or have failed.
  await page.evaluate(()=>window.__setTechMe({id:'owner-B',roles:['client'],performer:null}));
  await pending('GET',catalog,3);await pending('GET',garage,3);
  ensure(await page.getByRole('option',{name:/А111АА/}).count()===0,
    'Previous owner garage plate leaked into next account');
  ensure(await page.getByRole('heading',{name:'Документ владельца A'}).count()===0,
    'Previous account catalog remained visible during refresh');
  await settle('GET',catalog,2,'reject','offline after switch');
  await settle('GET',garage,2,'reject','offline after switch');
  await page.getByRole('button',{name:'Повторить загрузку гаража'}).click();
  await page.getByRole('button',{name:'Повторить загрузку каталога'}).click();
  await pending('GET',catalog,4);await pending('GET',garage,4);
  await settle('GET',catalog,3,'resolve',{audiences:['driver'],documents:[doc('Документ владельца B','DAF')]});
  await settle('GET',garage,3,'resolve',[{id:'vehicle-B',brand:'DAF',model:'XF',year:2020,plate:'В222ВВ'}]);
  await page.getByRole('heading',{name:'Документ владельца B'}).waitFor();
  await page.getByRole('option',{name:/В222ВВ/}).waitFor({state:'attached'});
  await page.getByRole('combobox',{name:'Машина из моего гаража'}).selectOption('vehicle-B');
  ensure(await page.getByRole('combobox',{name:'Машина из моего гаража'}).inputValue()==='vehicle-B','Garage vehicle B cannot be selected');

  // Real repair-cases component: two overlapping searches must not let an
  // older response replace the later explicitly requested search results.
  await page.evaluate(()=>{
    window.__setTechMe({id:'master-A',roles:['master'],
      performer:{verification:'approved'}});
    window.__setTechView('repair');
  });
  await pending('GET','/api/tech/repair-cases?q=',1);
  await page.getByRole('textbox',{name:'Поиск кейса'}).fill('Scania');
  // Simulate a re-entrant native form submit while an earlier GET is still
  // pending (a click is intentionally disabled by the pending state).
  await page.locator('form.compose').dispatchEvent('submit');
  await pending('GET','/api/tech/repair-cases?q=Scania',1);
  await settle('GET','/api/tech/repair-cases?q=Scania',0,'resolve',
    {items:[caseFile('case-new','Scania')]});
  await page.getByText('Scania R450',{exact:false}).first().waitFor();
  await settle('GET','/api/tech/repair-cases?q=',0,'resolve',
    {items:[caseFile('case-old','OldMake')]});
  ensure(await page.getByText('OldMake R450',{exact:false}).count()===0,
    'Late, stale repair search replaced the latest result');

  // Same-query 503 preserves only the verified prior selection, not another query.
  const search=page.getByRole('textbox',{name:'Поиск кейса'});
  const searchButton=page.getByRole('button',{name:'Поиск',exact:true});
  const scaniaPath='/api/tech/repair-cases?q=Scania',dafPath='/api/tech/repair-cases?q=DAF';
  await searchButton.click();await pending('GET',scaniaPath,2);
  await settle('GET',scaniaPath,1,'rejectApi',{status:503,code:'unavailable',message:'Временная ошибка'});
  await page.getByText('Последняя подтверждённая выборка по этому запросу. Не удалось обновить.',{exact:true}).waitFor();
  ensure(await page.getByText('Scania R450',{exact:false}).count()===1,'same-query 503 erased verified case');
  await search.fill('DAF');await searchButton.click();await pending('GET',dafPath,1);
  ensure(await page.getByText('Scania R450',{exact:false}).count()===0,'new query shows stale cases');
  await settle('GET',dafPath,0,'rejectApi',{status:503,code:'unavailable',message:'Временная ошибка'});
  await page.getByRole('button',{name:'Повторить загрузку кейсов'}).click();await pending('GET',dafPath,2);
  await settle('GET',dafPath,1,'resolve',{items:[caseFile('case-daf','DAF')]});
  await page.getByText('DAF R450',{exact:false}).waitFor();
  await searchButton.click();await pending('GET',dafPath,3);
  await settle('GET',dafPath,2,'rejectApi',{status:403,code:'forbidden',message:'Доступ отозван'});
  const revoked=page.getByRole('alert').filter({hasText:'Доступ отозван'});
  await revoked.waitFor({state:'visible'});
  await revoked.getByRole('button',{name:'Повторить загрузку кейсов',exact:true}).waitFor({state:'visible'});
  ensure(await page.getByText('DAF R450',{exact:false}).count()===0,'403 must not display cached cases');
  await page.getByRole('button',{name:'Повторить загрузку кейсов'}).click();await pending('GET',dafPath,4);
  await settle('GET',dafPath,3,'resolve',{items:[caseFile('case-daf','DAF')]});
  await page.getByText('DAF R450',{exact:false}).waitFor();
  await searchButton.click();await pending('GET',dafPath,5);
  await settle('GET',dafPath,4,'rejectApi',{status:503,code:'unavailable',message:'Временная ошибка'});
  await page.getByText('Последняя подтверждённая выборка по этому запросу. Не удалось обновить.',{exact:true}).waitFor();
  console.log('PASS QA24H-12-28 retained same-query cases only on 5xx');

  await page.evaluate(()=>window.__setTechMe({id:'master-B',roles:['master'],
    performer:{verification:'approved'}}));
  await pending('GET','/api/tech/repair-cases?q=',2);
  ensure(await page.getByText('Scania R450',{exact:false}).count()===0&&await page.getByText('DAF R450',{exact:false}).count()===0,
    'Private repair result leaked into another master account');
  await settle('GET','/api/tech/repair-cases?q=',1,'reject','offline');
  await page.getByRole('button',{name:'Повторить загрузку кейсов'}).click();
  await pending('GET','/api/tech/repair-cases?q=',3);
  await settle('GET','/api/tech/repair-cases?q=',2,'resolve',{items:[]});
  await page.getByText('Проверенных случаев по запросу пока нет.').waitFor();

  // Submit errors keep typed specialist knowledge; successful retry hides
  // the pending draft without publishing it to the approved catalog.
  await page.getByRole('button',{name:'Добавить случай ремонта'}).click();
  await page.getByRole('textbox',{name:'Марка',exact:true}).fill('DAF');
  await page.getByRole('textbox',{name:'Симптомы'}).fill('Синтетические симптомы, записанные специалистом');
  await page.getByRole('textbox',{name:'Проверки'}).fill('Проведена проверка синтетического электроблока');
  await page.getByRole('textbox',{name:'Результат'}).fill('Тестовая замена детали устранила синтетическую ошибку');
  await page.getByRole('button',{name:'Отправить на проверку'}).click();
  await pending('POST','/api/tech/repair-cases',1);
  await settle('POST','/api/tech/repair-cases',0,'rejectApi',{status:422,code:'invalid_case',message:'Уточните описание ремонта'});
  await page.getByRole('alert').getByText('Уточните описание ремонта').waitFor();
  ensure((await page.getByRole('textbox',{name:'Симптомы'}).inputValue()).includes('Синтетические'),
    'Failed submission erased technical draft');
  await page.getByRole('button',{name:'Отправить на проверку'}).click();
  await pending('POST','/api/tech/repair-cases',2);
  await settle('POST','/api/tech/repair-cases',1,'resolve',{id:'12345',reviewState:'pending',published:false});
  await page.getByText(/Получена квитанция отправки кейса №12345 на техническую проверку\. Текущий статус публикации проверяется отдельно\./).waitFor();
  // An uncertain transport failure is NOT a definitive rejection. Keep the
  // draft and forbid a second write rather than creating duplicate cases.
  await page.getByRole('button',{name:'Добавить случай ремонта'}).click();
  await page.getByRole('textbox',{name:'Марка',exact:true}).fill('DAF');
  await page.getByRole('textbox',{name:'Симптомы'}).fill('Синтетические симптомы для неизвестного исхода');
  await page.getByRole('textbox',{name:'Проверки'}).fill('Проведена проверка синтетического электроблока');
  await page.getByRole('textbox',{name:'Результат'}).fill('Тестовая замена детали устранила синтетическую ошибку');
  await page.getByRole('button',{name:'Отправить на проверку'}).click();
  await pending('POST','/api/tech/repair-cases',3);
  await settle('POST','/api/tech/repair-cases',2,'reject','offline POST');
  await page.getByText(/Ответ об отправке не подтверждён/).waitFor();
  ensure(await page.getByRole('button',{name:'Отправить на проверку'}).isDisabled(),'Unknown outcome allowed duplicate POST');
  ensure((await page.getByRole('textbox',{name:'Симптомы'}).inputValue()).includes('неизвестного исхода'),'Unknown outcome erased draft');
  ensure(await page.evaluate(()=>window.__techMock.calls.filter(p=>p.method==='POST'&&p.path==='/api/tech/repair-cases').length)===3,'Unexpected case replay');

  // The moderation queue belongs to ADMIN, not the current specialist.
  await page.evaluate(()=>{
    window.__setTechMe({id:'admin-A',roles:['admin'],performer:null});
    window.__setTechView('review');
  });
  const reviewPath='/api/admin/tech/repair-cases';
  await pending('GET',reviewPath,1);
  await settle('GET',reviewPath,0,'reject','offline admin');
  await page.getByRole('button',{name:'Повторить загрузку очереди'}).click();
  await pending('GET',reviewPath,2);
  await settle('GET',reviewPath,1,'resolve',{items:[caseFile('123','Iveco')]});
  await page.getByText('Iveco R450',{exact:false}).first().waitFor();
  const approve=page.getByRole('button',{name:'Одобрить'});
  ensure(await approve.isDisabled(),'Admin approved a case without review notes');
  await page.getByRole('textbox',{name:'Основание проверки 123'})
    .fill('Документы проверены, пример подтверждён.');
  await approve.click();
  const action='/api/admin/tech/repair-cases/123/review';
  await pending('POST',action,1);
  await settle('POST',action,0,'resolve',{id:'123',review_state:'approved'});
  await pending('GET',reviewPath,3);
  await settle('GET',reviewPath,2,'resolve',{items:[]});
  await page.getByText('Кейс одобрен после проверки.').waitFor();
  ensure(await page.getByText('Iveco R450',{exact:false}).count()===0,
    'Reviewed case remained in pending queue');

  await page.evaluate(()=>window.__setTechMe({id:'master-C',roles:['master'],
    performer:{verification:'approved'}}));
  await page.getByText('Проверка и публикация кейсов доступны только администратору.').waitFor();
  ensure(await page.getByRole('button',{name:'Одобрить'}).count()===0,
    'Non-admin retained review controls after account switch');

  ensure(errors.length===0,'React/browser errors: '+errors.join('; '));
  console.log('PASS: TechBase recovery, garage isolation, repair search races, draft retry and admin review ACL');
}finally{await browser.close();}

// Material filter acceptance runs on route-fulfilled data and the built app.
await import('./techbase-material-empty-recovery-20261211.mjs');

// Verify the case screens in the real built web app at phone and PC widths.
await import('./technical-case-recovery-20261213.mjs');
