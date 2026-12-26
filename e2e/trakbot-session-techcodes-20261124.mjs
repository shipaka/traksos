// TRAKBOT-SESSION-TECHCODES-20261124: actual React components in Chromium.
// Synthetic deferred API: never sends real assistant prompts or private documents.
import { build } from 'esbuild';
import { chromium } from 'playwright';

const uiStub = `
  import {createContext,useContext} from 'react';
  export const C = createContext({me:null});
  export const useMe = () => useContext(C);
  export const Back = ({to}) => <a href={'#/'+to}>Назад</a>;
`;
const apiStub = `
  function request(method,path,body,options) {
    if (!((method==='GET'&&(path==='/api/trakbot/messages'||path.startsWith('/api/trakbot/messages?before=')||path.startsWith('/api/tech/codes?q=')))||
        (method==='DELETE'&&path==='/api/trakbot/messages')||
        (method==='POST'&&(path==='/api/trakbot/answer'||path==='/api/trakbot/parts/lookup')))) {
      throw Error('Unexpected TrakBot fixture request: '+method+' '+path);
    }
    const record = {method,path,body,aborted:!!options?.signal?.aborted};
    // Deliberately allow resolve() after abort so stale-result guards are tested
    // against a transport that does not honor cancellation.
    options?.signal?.addEventListener('abort',()=>{record.aborted=true;},{once:true});
    const mock = window.__botMock;
    mock.calls.push(record);
    return new Promise((resolve,reject) => mock.pending.push({...record,resolve,reject}));
  }
  export const api = request;
  export const getSessionEpoch = () => window.__botMock.epoch;
  export const get = (path) => request('GET',path);
  export const post = (path,body) => request('POST',path,body);
  export const del = (path) => request('DELETE',path);
`;
const bundle = await build({
  stdin: {
    contents: `
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {C} from './web/src/ui.tsx';
      import {TrakBotChat,TechCodes} from './web/src/screens/trakbot.tsx';
      import {TrakBotParts} from './web/src/screens/trakbotParts.tsx';
      window.__botMock={calls:[],pending:[],epoch:0};
      window.confirm=()=>true;
      function TestApp(){
        const [me,setMe]=useState({id:'owner-A',roles:['client'],performer:null});
        const [screen,setScreen]=useState('chat');
        window.__setBotMe=setMe; window.__setBotScreen=setScreen;
        window.__replaceBotSession=()=>{
          window.__botMock.epoch++;
          window.dispatchEvent(new Event('traksos-auth-session-change'));
          setMe(previous=>({...previous}));
        };
        return <C.Provider value={{me}}>
          {screen==='chat'?<TrakBotChat key="full"/>:screen==='compact'?<TrakBotChat key="compact" compact/>:
            screen.startsWith('shop-')?<main key={screen} data-fixture-bot-screen={screen}><div style={{height:screen==='shop-visible'?0:900}}/>
              <TrakBotParts surface="shop" vehicle={{make:'MOCK',model:'Synthetic',year:'2020',searchCatalog:()=>{throw Error('Unexpected search')}}}/>
              <div style={{height:800}}/></main>:<TechCodes/>}
        </C.Provider>;
      }
      createRoot(document.getElementById('root')).render(<TestApp/>);
    `,
    resolveDir:process.cwd(), sourcefile:'trakbot-session-entry.tsx', loader:'tsx',
  },
  bundle:true, write:false, outdir:'e2e/.temporary-trakbot-build',
  platform:'browser', format:'iife', jsx:'automatic',
  plugins:[{
    name:'bot-mock-transport-only',
    setup(b) {
      b.onResolve({filter:/./},args=>{
        if(args.path==='../ui.tsx'||args.path==='./web/src/ui.tsx')
          return {path:'ui',namespace:'trakbot-stub'};
        if(args.path==='../api.ts')return {path:'api',namespace:'trakbot-stub'};
        if(args.path.endsWith('.css'))return {path:args.path,namespace:'trakbot-style'};
      });
      b.onLoad({filter:/./,namespace:'trakbot-stub'},args=>({resolveDir:process.cwd(),
        contents:args.path==='ui'?uiStub:apiStub,
        loader:args.path==='ui'?'tsx':'js',
      }));
      b.onLoad({filter:/./,namespace:'trakbot-style'},()=>({contents:'',loader:'js'}));
    },
  }],
});
const js=bundle.outputFiles.find(x=>x.path.endsWith('.js'))?.text;
if(!js)throw Error('Bot React bundle is missing');
const check=(condition,message)=>{if(!condition)throw Error(message);};
const bot=(id,body)=>({id,role:'bot',body,created_at:'2026-11-24T00:00:00Z'});
const human=(id,body)=>({id,role:'user',body,created_at:'2026-11-24T00:00:00Z'});
const response=(messages,aiAvailable=false)=>({messages,freePilot:true,aiAvailable,aiTransport:'api',aiQuota:aiAvailable?{today:1,dayLimit:5,month:7,monthLimit:30,available:true}:null});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage']} : {});
try {
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:js});
  const H='/api/trakbot/messages',A='/api/trakbot/answer';
  const count=(method,path)=>page.evaluate(({method,path})=>
    window.__botMock.pending.filter(x=>x.method===method&&x.path===path).length,{method,path});
  const wait=(method,path,n)=>page.waitForFunction(({method,path,n})=>
    window.__botMock.pending.filter(x=>x.method===method&&x.path===path).length>=n,{method,path,n});
  const finish=(method,path,index,what,data)=>page.evaluate(({method,path,index,what,data})=>{
    const q=window.__botMock.pending.filter(x=>x.method===method&&x.path===path)[index];
    if(!q)throw Error('Missing '+method+' '+path+' #'+index);
    q[what](what==='reject' ? (typeof data==='string' ? Error(data) : Object.assign(Error(data.message),data)) : data);
  },{method,path,index,what,data});
  // Let resolved deferred promises and React rendering settle before negative assertions.
  const settleRender=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const messages=page.getByRole('textbox',{name:'Сообщение TrakBot'});
  await wait('GET',H,1);
  check(await messages.isDisabled(),'Chat could send before private history is known');
  await finish('GET',H,0,'resolve',response([bot('bot-A','SECRET-TRAKBOT-OWNER-A')],true));
  await page.getByText('SECRET-TRAKBOT-OWNER-A').waitFor();
  const aiSwitch=page.getByRole('switch',{name:'Подсказки ИИ'});
  await aiSwitch.waitFor();
  check(!await aiSwitch.isChecked(),'AI switch must be off by default');
  check(await page.getByRole('checkbox',{name:/Разрешаю/}).count()===0,'Consent exposed while off');
  await aiSwitch.check();
  await page.getByText('Осталось ИИ-запросов: сегодня 4 из 5 · в этом месяце 23 из 30 (МСК).',{exact:true}).waitFor();
  check(!await page.locator('.trakbot-vehicle').evaluate(el=>el.open),'Mobile vehicle block should start closed');
  await page.locator('.trakbot-vehicle summary').press('Enter');
  await page.getByRole('textbox',{name:'Марка'}).fill('SECRET-VEHICLE-A');
  await messages.fill('Диагностика А');
  await page.getByRole('checkbox',{name:/Разрешаю/}).check();
  await page.getByRole('button',{name:'Отправить'}).click();
  await wait('POST',A,1);
  const postA=await page.evaluate(()=>window.__botMock.calls.find(x=>x.method==='POST'&&x.path==='/api/trakbot/answer'));
  check(postA?.body?.allowAiProcessing===true,'Explicit AI consent not included for account A');
  await page.evaluate(()=>window.__setBotMe({id:'owner-B',roles:['client'],performer:null}));
  await wait('GET',H,2);
  check(await page.getByText('SECRET-TRAKBOT-OWNER-A').count()===0,
    'Private messages from old chat survived account switch');
  // New chat must clear old vehicle input even if it is not rendered as text.
  check(await page.getByRole('textbox',{name:'Марка',includeHidden:true}).inputValue()==='',
    'Old vehicle metadata was inherited by account B');
  check(await page.getByRole('checkbox',{name:/Разрешаю/}).count()===0,
    'Old AI consent was inherited by account B');
  check(await messages.isDisabled(),'Account B can send before loading B history');
  await finish('POST',A,0,'resolve',{
    userMessage:human('user-A','Диагностика А'),
    message:bot('answer-A','SECRET-ASYNC-REPLY-A'),freePilot:true,
  });
  await settleRender();
  check(await page.getByText('SECRET-ASYNC-REPLY-A').count()===0,
    'Late A POST reply appeared inside B session');
  await finish('GET',H,1,'reject','offline');
  await page.getByRole('button',{name:'Повторить загрузку переписки'}).click();
  await wait('GET',H,3);
  await finish('GET',H,2,'resolve',response([bot('bot-B','PRIVATE-TRAKBOT-OWNER-B')],true));
  await page.getByText('PRIVATE-TRAKBOT-OWNER-B').waitFor();
  check(!await aiSwitch.isChecked(),'Account B inherited account A AI mode');
  await aiSwitch.check();
  check(!await page.getByRole('checkbox',{name:/Разрешаю/}).isChecked(),'Account B inherited consent');
  await aiSwitch.uncheck();

  // POST can commit before transport timeout. An observed new matching pair
  // clears the draft and never silently posts the same body twice.
  await messages.fill('Вопрос Б');
  await page.getByRole('button',{name:'Отправить'}).click();
  await wait('POST',A,2);
  const postB=await page.evaluate(()=>window.__botMock.calls.filter(x=>
    x.method==='POST'&&x.path==='/api/trakbot/answer')[1]);
  check(postB?.body?.allowAiProcessing===false,
    'A previous account AI consent leaked into B POST');
  await finish('POST',A,1,'reject','connection lost after write');
  await wait('GET',H,4);
  check(await messages.isDisabled(),'Post reconciliation unlocked a racing composer');
  await finish('GET',H,3,'resolve',response([
    human('human-B','Вопрос Б'),bot('bot-B2','CONFIRMED-ANSWER-B'),
  ]));
  await page.getByText('CONFIRMED-ANSWER-B').waitFor();
  await page.getByText('В истории появился такой же вопрос и ответ.',{exact:false}).waitFor();
  check(await messages.inputValue()==='','Observed matching pair left a duplicate-ready draft');
  check(await count('POST',A)===2,'POST silently retried after uncertain timeout');

  // Deletion is also isolated: a late DELETE from B cannot clear account C.
  // aria-label overrides the visible caption in the accessible name.
  // Keep both contracts and a real pointer click; never force or call DELETE directly.
  const clearButton=page.getByRole('button',{name:'Очистить историю TrakBot',exact:true});
  await clearButton.waitFor({state:'visible'});
  check((await clearButton.innerText()).trim()==='Очистить мою переписку',
    'Clear-history action lost its visible caption');
  await clearButton.click();
  await wait('DELETE',H,1);
  check(await messages.isDisabled(),'Pending deletion did not lock the composer');
  await page.evaluate(()=>window.__setBotMe({id:'owner-C',roles:['client'],performer:null}));
  await wait('GET',H,5);
  await finish('GET',H,4,'resolve',response([bot('bot-C','PRIVATE-TRAKBOT-OWNER-C')]));
  await page.getByText('PRIVATE-TRAKBOT-OWNER-C').waitFor();
  await finish('DELETE',H,0,'resolve',{cleared:true});
  await settleRender();
  check(await page.getByText('PRIVATE-TRAKBOT-OWNER-C').count()===1,
    'Old deletion cleared a newer account');

  // A consultation link belongs to its persisted message and never creates a request on render.
  const savedAction={...bot('consult-C','Нет проверенной расшифровки'),action_path:'/new/consult',action_label:'Связаться с мастером'};
  await page.evaluate(()=>window.__setBotScreen('compact'));
  await wait('GET',H,6);
  await finish('GET',H,5,'resolve',response([savedAction]));
  const consult=page.getByRole('link',{name:'Связаться с мастером'});
  await consult.waitFor();
  check(await consult.getAttribute('href')==='#/new/consult?from=trakbot','Consultation points to the wrong form');
  await page.evaluate(()=>window.__setBotScreen('chat'));
  await wait('GET',H,7);
  await finish('GET',H,6,'resolve',response([savedAction]));
  await consult.waitFor();
  check(await consult.count()===1,'Duplicated persisted consultation action');
  check(await count('POST',A)===2,'Rendering a saved action submitted a new request');
  await page.evaluate(()=>window.__setBotMe({id:'owner-C',roles:['service'],performer:null}));
  await wait('GET',H,8);
  const oldDocs={...bot('docs-C','Старая ссылка на документы'),action_path:'/work/docs',action_label:'Проверка документов'};
  const oldTech={...bot('tech-C','Старая ссылка на техбазу'),action_path:'/tech/codes',action_label:'Техническая база'};
  const insurerAction={...bot('insurance-C','Ссылка на страховые заявки'),action_path:'/insurance/requests',action_label:'Страховые заявки'};
  await finish('GET',H,7,'resolve',response([savedAction,oldDocs,oldTech,insurerAction]));
  await page.getByText(savedAction.body).waitFor();
  check(await consult.count()===0,'Consultation action leaked into specialist-only role');

  check(await page.getByRole('link',{name:'Проверка документов'}).count()===0,'Old master documents link leaked into STO');
  check(await page.getByRole('link',{name:'Техническая база',exact:true}).count()===0,'Unverified specialist sees protected link');
  check(await page.getByRole('link',{name:'Страховые заявки'}).count()===0,'Insurance queue link leaked into STO');
  await page.evaluate(()=>window.__setBotMe({id:'insurer-C',roles:['insurer'],performer:null}));
  await wait('GET',H,9);
  await finish('GET',H,8,'resolve',response([insurerAction]));
  const insuranceLink=page.getByRole('link',{name:'Страховые заявки'});
  await insuranceLink.waitFor();
  check(await insuranceLink.getAttribute('href')==='#/insurance/requests','Insurance action points to wrong queue');

  // Tech codes: stale out-of-order lookups and changed specialist rights.
  await page.evaluate(()=>{
    window.__setBotMe({id:'mechanic-A',roles:['master'],performer:{verification:'approved'}});
    window.__setBotScreen('tech');
  });
  const tech=page.getByRole('textbox',{name:'Поиск кода'});
  await tech.fill('P0087');
  await page.getByRole('button',{name:'Искать'}).click();
  const pOld='/api/tech/codes?q=P0087';
  await wait('GET',pOld,1);
  await tech.fill('P0090');
  check(await page.getByText('Совпадений пока нет').count()===0,
    'No-result text shown before a response');
  await page.getByRole('button',{name:'Искать'}).click();
  const pNew='/api/tech/codes?q=P0090';
  await wait('GET',pNew,1);
  await finish('GET',pOld,0,'resolve',{items:[{
    code:'P0087',title_en:'OLD-SECRET-TECH-RESULT',title_ru:null,
    detail_en:null,detail_ru:null,source_url:'https://example.com/old',review_state:'unverified',
  }]});
  await settleRender();
  check(await page.getByText('OLD-SECRET-TECH-RESULT').count()===0,
    'Older search overwrote current specialist query');
  await finish('GET',pNew,0,'resolve',{items:[{
    code:'P0090',title_en:'CURRENT-TECH-RESULT',title_ru:null,
    detail_en:null,detail_ru:null,source_url:'https://example.com/new',review_state:'external_reviewed',
  }]});
  await page.getByText('CURRENT-TECH-RESULT').waitFor();
  await page.evaluate(()=>window.__setBotMe({id:'mechanic-A',roles:['master'],performer:{verification:'pending'}}));
  await page.getByText('Доступ ограничен').waitFor();
  check(await page.getByText('CURRENT-TECH-RESULT').count()===0,
    'Revoked technician retained private search results');
  await page.evaluate(()=>window.__setBotMe({id:'admin-B',roles:['admin'],performer:null}));
  await tech.waitFor();
  check((await tech.inputValue())==='', 'New staff member inherited technician query');
  // Retry a failed read from within the live chat; it keeps the current list.
  await page.evaluate(()=>{window.__setBotMe({id:'history-owner',roles:['client']});window.__setBotScreen('chat');});
  await wait('GET',H,10);
  await finish('GET',H,9,'resolve',{...response([human('3','TIMELINE-LATEST')]),nextBefore:'3'});
  const olderPath=H+'?before=3';
  await page.getByRole('button',{name:'Показать более ранние сообщения'}).press('Enter');
  await wait('GET',olderPath,1);
  await finish('GET',olderPath,0,'reject','offline');
  await page.getByText('TIMELINE-LATEST').waitFor();
  await page.getByRole('button',{name:'Повторить загрузку ранних сообщений'}).press('Enter');
  await wait('GET',olderPath,2);
  await finish('GET',olderPath,1,'resolve',{...response([human('1','TIMELINE-FIRST'),human('2','TIMELINE-SECOND')]),nextBefore:null});
  const reached=page.getByRole('status').filter({hasText:'Показаны более ранние сообщения.'});
  await reached.waitFor();
  check(await reached.evaluate(el=>el===document.activeElement),'Earlier history lost keyboard focus');
  const parts=await page.locator('.msgs .msg').allTextContents();
  check(parts.join('|')==='TIMELINE-FIRST|TIMELINE-SECOND|TIMELINE-LATEST','Expected older messages before the retained latest page');
  check(await page.getByRole('button',{name:'Показать более ранние сообщения'}).count()===0,'End of history still offered another page');
  check(await count('POST',A)===2,'Earlier history view sent a message');
  for (const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]) {
    await page.setViewportSize({width,height});
    const startGet=await count('GET',H), startPost=await count('POST',A), startDelete=await count('DELETE',H);
    await page.evaluate(w=>window.__setBotMe({id:'recover-'+w,roles:['client']}),width);
    await wait('GET',H,startGet+1);
    const previous=bot('old-'+width,'RETAINED-TIMELINE-'+width);
    await finish('GET',H,startGet,'resolve',response([previous]));
    await page.getByText(previous.body).waitFor();
    const vehicle=page.locator('.trakbot-vehicle');
    check(await vehicle.evaluate(el=>el.open)===(width>=900),'Vehicle details initial state does not suit the viewport: '+width);
    if(width<900)await vehicle.locator('summary').press('Enter');
    const year=page.getByRole('textbox',{name:'Год выпуска'});
    const submit=page.getByRole('button',{name:'Отправить'});
    const verify=page.getByRole('button',{name:'Проверить историю',exact:true});
    await messages.fill('AB-123');
    for (const invalid of ['202','0000','1979','2101']) {
      await year.fill(invalid);
      await submit.press('Enter');
      await page.getByText('Укажите год от 1980 до 2100 или оставьте поле пустым.').waitFor();
      check(await year.evaluate(el=>el===document.activeElement),'Invalid year did not focus the field: '+width);
      check(await year.getAttribute('aria-invalid')==='true','Invalid year not marked: '+width);
      check(await count('POST',A)===startPost,'Invalid year was sent or silently omitted: '+width);
      check(await messages.inputValue()==='AB-123','Invalid year removed draft: '+width);
    }
    await year.fill('1980');
    await submit.press('Enter');
    await wait('POST',A,startPost+1);
    const acceptedYear=await page.evaluate(({A,startPost})=>window.__botMock.calls.filter(x=>x.method==='POST'&&x.path===A)[startPost].body.vehicle.year,{A,startPost});
    check(acceptedYear===1980,'Valid year not sent: '+width);
    await finish('POST',A,startPost,'reject',{status:400,code:'validation',message:'Контрольный отказ формы'});
    await page.getByText('Контрольный отказ формы').waitFor();
    check(await count('GET',H)===startGet+1 && await verify.count()===0,'Known refusal did not act as pre-write: '+width);
    check(await messages.inputValue()==='AB-123','Server refusal removed draft: '+width);
    await year.fill('');
    await submit.press('Enter');
    await wait('POST',A,startPost+2);
    const omittedYear=await page.evaluate(({A,startPost})=>Object.hasOwn(window.__botMock.calls.filter(x=>x.method==='POST'&&x.path===A)[startPost+1].body.vehicle,'year'),{A,startPost});
    check(!omittedYear,'Optional blank year was sent: '+width);
    await finish('POST',A,startPost+1,'reject',{status:503,code:'error',message:'Ответ потерян'});
    await wait('GET',H,startGet+2);
    await finish('GET',H,startGet+1,'reject','offline');
    await verify.waitFor();
    check(await submit.isDisabled()&&await clearButton.isDisabled(),'Ambiguous POST left a write enabled: '+width);
    check(await messages.inputValue()==='AB-123','Ambiguous POST removed draft: '+width);
    await verify.press('Enter');
    await wait('GET',H,startGet+3);
    await finish('GET',H,startGet+2,'resolve',response([
      previous,human('found-'+width,'AB-123'),bot('reply-'+width,'RECOVERED-ANSWER-'+width),
    ]));
    const matched=page.getByText('В истории появился такой же вопрос и ответ.',{exact:false});
    await matched.waitFor();
    check(await matched.evaluate(el=>el===document.activeElement),'POST recovery lost keyboard focus: '+width);
    check(await messages.inputValue()==='' && await count('POST',A)===startPost+2,'POST recovery resent or retained matching draft: '+width);
    await messages.fill('Ещё не отправлено');
    await clearButton.press('Enter');
    await wait('DELETE',H,startDelete+1);
    if (width===568) await finish('DELETE',H,startDelete,'resolve',null);
    else await finish('DELETE',H,startDelete,'reject',{status:503,code:'error',message:'Ответ потерян'});
    await verify.press('Enter');
    await wait('GET',H,startGet+4);
    await finish('GET',H,startGet+3,'resolve',{messages:null});
    await page.getByText('Не удалось проверить историю.',{exact:false}).waitFor();
    check(await submit.isDisabled()&&await clearButton.isDisabled(),'Malformed read unlocked writes: '+width);
    check(await page.getByText('RECOVERED-ANSWER-'+width).count()===1,'Malformed read erased the timeline: '+width);
    await verify.press('Enter');
    await wait('GET',H,startGet+5);
    await finish('GET',H,startGet+4,'resolve',response(width===320?[previous]:[]));
    const deletion=page.getByText(width===320?'История обновлена: в ней есть сообщения.':'История обновлена: сообщений нет.',{exact:width!==320});
    await deletion.waitFor();
    check(await deletion.evaluate(el=>el===document.activeElement),'DELETE recovery lost keyboard focus: '+width);
    check(await count('DELETE',H)===startDelete+1,'Readback silently repeated deletion: '+width);
    check(await messages.inputValue()==='Ещё не отправлено','DELETE recovery erased unsent text: '+width);
    console.log('PASS: TrakBot year + explicit refusal + POST/DELETE readback '+width+'×'+height);
  }
  await page.setViewportSize({width:320,height:568});
  const compactGet=await count('GET',H), compactPost=await count('POST',A);
  await page.evaluate(()=>{window.__setBotMe({id:'recovery-compact',roles:['client']});window.__setBotScreen('compact');});
  await wait('GET',H,compactGet+1);
  await finish('GET',H,compactGet,'resolve',response([]));
  const vehicleDetails=page.locator('.trakbot-vehicle');
  const year=page.getByRole('textbox',{name:'Год выпуска'});
  const submit=page.getByRole('button',{name:'Отправить'});
  await vehicleDetails.locator('summary').click();
  await year.fill('202');
  await vehicleDetails.locator('summary').click();
  await messages.fill('Новый вопрос');
  await submit.press('Enter');
  await page.getByText('Укажите год от 1980 до 2100 или оставьте поле пустым.').waitFor();
  check(await vehicleDetails.evaluate(el=>el.open)&&await year.evaluate(el=>el===document.activeElement),'Collapsed vehicle options did not open and focus');
  await year.fill('2100');
  await submit.press('Enter');
  await wait('POST',A,compactPost+1);
  await finish('POST',A,compactPost,'reject','offline');
  await wait('GET',H,compactGet+2);
  await finish('GET',H,compactGet+1,'resolve',response([]));
  await page.getByRole('button',{name:'Проверить историю',exact:true}).press('Enter');
  await wait('GET',H,compactGet+3);
  await year.focus();
  await finish('GET',H,compactGet+2,'resolve',response([]));
  await page.getByText('Такой вопрос с ответом не найден.',{exact:false}).waitFor();
  check(await year.evaluate(el=>el===document.activeElement),'Readback stole focus after focus moved');
  check(await messages.inputValue()==='Новый вопрос','Non-matching readback lost the draft');
  await page.evaluate(()=>window.confirm=()=>false);
  await submit.press('Enter');
  check(await count('POST',A)===compactPost+1,'Canceled manual retry sent the draft');
  console.log('PASS: TrakBot compact disclosure, no focus theft and canceled retry');
  // Use only the deferred fixture endpoint; no provider, supplier or live traffic.
  const partsPath='/api/trakbot/parts/lookup';
  const panel=page.getByRole('region',{name:'Подбор запчастей',exact:true});
  await panel.getByRole('button',{name:'Подобрать запчасть',exact:true}).click();
  const partInput=panel.getByRole('textbox',{name:'Название детали или артикул',exact:true});
  const lookup=panel.getByRole('button',{name:'Найти запчасть',exact:true});
  const newPart={article:'8-98231-391-1',manufacturer:'Isuzu',title:'Учебный датчик',make:'Isuzu',model:'N',referenceOnly:true};
  await partInput.fill('VIN WDB12345678901234');
  await lookup.click();
  await panel.getByRole('alert').filter({hasText:'Уберите VIN'}).waitFor();
  check(await count('POST',partsPath)===0,'Parts lookup sent private VIN');
  await partInput.fill('Учебный фильтр');
  check(await count('POST',partsPath)===0,'Typing silently requested partsPath');
  await lookup.click();
  await wait('POST',partsPath,1);
  check(await lookup.isDisabled(),'Pending part lookup not locked');
  await partInput.fill('Учебный датчик');
  await lookup.click();
  await wait('POST',partsPath,2);
  const partCalls=await page.evaluate(path=>window.__botMock.calls.filter(x=>x.path===path),partsPath);
  check(partCalls[0].aborted===true,'Previous parts request did not abort after editing');
  check(JSON.stringify(partCalls[1].body)===JSON.stringify({query:'Учебный датчик'}),'Parts default payload leaked chat/vehicle/AI data');
  await finish('POST',partsPath,0,'resolve',{status:'match',message:'Устаревший ответ подбора',items:[newPart]});
  await settleRender();
  check(await panel.getByText('Устаревший ответ подбора',{exact:true}).count()===0,'Late parts answer leaked into new query');
  await finish('POST',partsPath,1,'resolve',{status:'match',message:'Совпадение в справочнике',items:[newPart]});
  const link=panel.getByRole('link',{name:'Проверить артикул в магазине',exact:true});
  await link.waitFor();
  check(await link.getAttribute('href')==='#/shop?article=8-98231-391-1','Part link did not preserve the exact article');
  check(await panel.getByText(/Совместимость с вашей машиной не подтверждена/).isVisible(),'Parts response asserted fitment');
  await partInput.fill('Учебное уточнение');
  await lookup.click();await wait('POST',partsPath,3);
  await finish('POST',partsPath,2,'resolve',{status:'clarify',message:'Уточните марку и модель.',items:[]});
  await panel.getByText('Уточните марку и модель.',{exact:true}).waitFor();
  check(await link.count()===0,'Clarification inherited a stale shop link');
  await partInput.fill('Старый сеанс');
  await lookup.click();await wait('POST',partsPath,4);
  await page.evaluate(()=>window.__replaceBotSession());
  await panel.getByRole('button',{name:'Подобрать запчасть',exact:true}).waitFor();
  await finish('POST',partsPath,3,'resolve',{status:'match',message:'Скрытый результат прежней сессии',items:[newPart]});
  await panel.getByRole('button',{name:'Подобрать запчасть',exact:true}).click();
  check(await partInput.inputValue()==='','New session inherited old parts query');
  check(await panel.getByText('Скрытый результат прежней сессии',{exact:true}).count()===0&&await link.count()===0,'Cross-session parts result leaked');
  check(await count('POST',partsPath)===4,'Parts session change reissued a request');
  console.log('PASS: TrakBot parts requests, privacy, exact link and stale response isolation');
  // The actual storefront disclosure must bring keyboard focus into view,
  // only when it would otherwise be below the fold. No lookup is submitted.
  const beforeShopCalls=await page.evaluate(()=>window.__botMock.calls.length);
  for(const [w,h,screen] of [[320,568,'shop-mobile'],[568,320,'shop-landscape'],[1440,900,'shop-visible']]){
    await page.setViewportSize({width:w,height:h});
    await page.evaluate(screen=>{window.__setBotScreen(screen);window.scrollTo(0,0);},screen);
    const shopPanel=page.locator('[data-fixture-bot-screen="'+screen+'"]').getByRole('region',{name:'Подбор запчастей',exact:true});
    const start=shopPanel.getByRole('button',{name:'Давай найдём',exact:true});
    await start.waitFor();
    if(screen!=='shop-visible'){
      await start.evaluate(el=>el.scrollIntoView({block:'end'}));
      await page.evaluate(()=>window.scrollBy(0,8));
    }
    const beforeScroll=await page.evaluate(()=>scrollY);
    await start.press('Enter');
    const field=shopPanel.getByRole('textbox',{name:'Название детали или артикул'});
    await field.waitFor();
    check(await field.evaluate(el=>{const r=el.getBoundingClientRect();return document.activeElement===el&&r.top>=0&&r.bottom<=innerHeight;}),'Storefront focused query is outside viewport '+w+'x'+h);
    if(screen==='shop-visible')check(await page.evaluate(()=>scrollY)===beforeScroll,'Visible query scrolled unnecessarily');
    await field.press('Escape');
    check(await shopPanel.getByRole('button',{name:'Давай найдём',exact:true}).evaluate(el=>document.activeElement===el),'Escape did not restore disclosure focus');
    check(await field.count()===0,'Escape did not close the storefront disclosure');
    check(await page.evaluate(()=>window.__botMock.calls.length)===beforeShopCalls,'Opening storefront focus initiated a lookup');
  }
  console.log('PASS: storefront assistant keyboard focus is visible without lookup');
  check(errors.length===0,'React runtime exceptions: '+errors.join('; '));
  console.log('PASS: TrakBot chat history, AI consent, pending POST/DELETE, retry and technical codes are isolated');
} finally { await browser.close(); }
