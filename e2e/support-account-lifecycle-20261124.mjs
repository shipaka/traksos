// SUPPORT-ATOMIC-LIFECYCLE-20261124: real React support UI in Chromium.
// Controlled transport: no live accounts, support tickets or payments.
import { build } from 'esbuild';
import { chromium } from 'playwright';

const uiStub=`
  import React,{createContext,useContext,useState,useEffect,useRef,useCallback} from 'react';
  import {onEvent} from './web/src/api.ts';
  export const TestContext=createContext({me:null,mode:'client'});
  export const useMe=()=>useContext(TestContext);
  export const useToast=()=>message=>window.__supportMock.toasts.push(message);
  export const go=path=>{location.hash='#/'+path;};
  export const Back=({to})=><a href={'#/'+to}>Назад</a>;
  export const Loading=({error})=><div role="status">{error||'Загружаю…'}</div>;
  export function useAction(){
    const [busy,setBusy]=useState(false);
    return {busy,run:async(fn)=>{setBusy(true);try{return await fn();}
      catch{return undefined;}finally{setBusy(false);}}};
  }
  // Deliberately preserve the real hook's stale-GET behavior. Keyed UI
  // boundaries must prevent a previous user's late private response showing.
  export function useLoad(fn,deps,reloadOn){
    const [data,setData]=useState(null);
    const [error,setError]=useState(null);
    const fnRef=useRef(fn);fnRef.current=fn;
    const reload=useCallback(async()=>{
      try{const result=await fnRef.current();setData(result);setError(null);}
      catch(e){setError(e.message);}
    },[]);
    useEffect(()=>{setData(null);reload();},deps);
    useEffect(()=>(reloadOn?onEvent(event=>reloadOn(event)&&reload()):undefined),deps);
    return {data,error,reload,setData};
  }
`;
const apiStub=`
  export class ApiError extends Error {constructor(status,code,message){super(message);this.status=status;this.code=code;}}
  window.__makeSupportApiError=(status,message)=>new ApiError(status,'validation',message);
  function call(method,path,body) {
    const m=window.__supportMock;
    const rec={method,path,body};
    m.calls.push(rec);
    return new Promise((resolve,reject)=>m.pending.push({...rec,resolve,reject}));
  }
  export const getToken=()=>window.__supportMock.token;
  export const getSessionEpoch=()=>window.__supportMock.epoch;
  export const get=path=>call('GET',path);
  export const post=(path,body)=>call('POST',path,body);
  export const fmtTime=value=>String(value||'');
  export const fmtPhone=value=>String(value||'');
  export const rub=value=>String(value);
  export function onEvent(fn){
    window.__supportMock.listeners.push(fn);
    return ()=>{window.__supportMock.listeners=window.__supportMock.listeners.filter(x=>x!==fn);};
  }
`;
const bundle=await build({
  stdin:{
    contents:`
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {TestContext} from './web/src/ui.tsx';
      import {SupportThread,SupportQueue,SupportList,SupportNew,Notifications} from './web/src/screens/support.tsx';
      import {useMe} from './web/src/ui.tsx';
      import {useNotificationInboxSummary} from './web/src/useNotificationInboxSummary.ts';
      window.__supportMock={calls:[],pending:[],listeners:[],token:'account-A',epoch:0,toasts:[]};
      function Badge(){const {me}=useMe();const {count}=useNotificationInboxSummary(me?.id??null,false);return <output aria-label="Непрочитанные">{count}</output>;}
      function App(){
        const [me,setMe]=useState({id:'account-A',roles:['client']});
        const [mode,setMode]=useState('client');
        const [view,setView]=useState('thread');
        const [ticket,setTicket]=useState('ticket-1');
        Object.assign(window,{__setSupportMe:me=>{window.__supportMock.epoch++;window.__supportMock.token=me?.id??null;setMe(me);},__setSupportMode:setMode,
          __setSupportView:setView,__setSupportTicket:setTicket,
          __emitSupport:event=>window.__supportMock.listeners.forEach(fn=>fn(event))});
        return <TestContext.Provider value={{me,mode}}>
          {view==='thread'?<SupportThread id={ticket}/>:
          view==='queue'?<SupportQueue/>:
          view==='new'?<SupportNew/>:
          view==='list'?<SupportList/>:view==='badge'?<Badge/>:<Notifications/>}
        </TestContext.Provider>;
      }
      createRoot(document.getElementById('root')).render(<App/>);
    `,
    resolveDir:process.cwd(),sourcefile:'support-account-lifecycle-entry.tsx',loader:'tsx',
  },
  bundle:true,write:false,outdir:'e2e/.temporary-support-build',
  platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{
    name:'synthetic-support-transport',
    setup(b){
      b.onResolve({filter:/./},arg=>{
        if(arg.path==='../native.ts')return {path:'native',namespace:'support-stub'};
        if(arg.path==='../ui.tsx'||arg.path==='./web/src/ui.tsx')return {path:'ui',namespace:'support-stub'};
        if(arg.path==='../api.ts'||arg.path==='./api.ts'||arg.path==='./web/src/api.ts')return {path:'api',namespace:'support-stub'};
      });
      b.onLoad({filter:/./,namespace:'support-stub'},arg=>({resolveDir:process.cwd(),
        contents:arg.path==='ui'?uiStub:arg.path==='native'?'export const native={isApp:false};':apiStub,loader:arg.path==='ui'?'tsx':'js',
      }));
    },
  }],
});
const js=bundle.outputFiles.find(f=>f.path.endsWith('.js'))?.text;
if(!js)throw Error('Support browser bundle is missing');
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const ticket=(text,status='open')=>({
  id:'ticket-1',number:45,topic:'Не работает приложение',status,
  createdAt:'2026-11-24T00:00:00Z',order:null,author:null,entry:null,
  messages:[{id:1,sender_id:'account-A',sender_name:'Клиент',from_staff:false,body:text}],
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  // A fulfilled loopback document supplies a secure context without real network.
  await page.route('**/*',route=>route.request().url()==='http://localhost:8765/'
    ?route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ru"><body><div id="root"></div></body></html>'})
    :route.abort());
  await page.goto('http://localhost:8765/');
  assert(await page.evaluate(()=>isSecureContext&&typeof crypto.randomUUID==='function'),'Secure UUID fixture required');
  await page.addScriptTag({content:js});
  const counts=(method,path)=>page.evaluate(({method,path})=>
    window.__supportMock.pending.filter(x=>x.method===method&&x.path===path).length,{method,path});
  const wait=(method,path,count)=>page.waitForFunction(({method,path,count})=>
    window.__supportMock.pending.filter(x=>x.method===method&&x.path===path).length>=count,
    {method,path,count});
  const finish=(method,path,index,what,data)=>page.evaluate(({method,path,index,what,data})=>{
    const rec=window.__supportMock.pending.filter(x=>x.method===method&&x.path===path)[index];
    if(!rec)throw Error('Missing '+method+' '+path+' index '+index);
    rec[what](what==='reject'?(typeof data==='object'?window.__makeSupportApiError(data.status,data.message):Error(data)):data);
  },{method,path,index,what,data});
  const thread='/api/support/ticket-1';
  await wait('GET',thread,1);
  // Unmount A before A's network response arrives.
  await page.evaluate(()=>window.__setSupportMe({id:'account-B',roles:['client']}));
  await wait('GET',thread,2);
  await finish('GET',thread,0,'resolve',ticket('SECRET-ACCOUNT-A'));
  assert(await page.getByText('SECRET-ACCOUNT-A').count()===0,
    'Late account A response was rendered in B support thread');
  await finish('GET',thread,1,'reject','offline');
  await page.getByRole('button',{name:'Повторить загрузку переписки'}).click();
  await wait('GET',thread,3);
  const timestampTicket=ticket('PRIVATE-ACCOUNT-B');
  timestampTicket.messages[0].created_at='2026-12-01T22:30:00Z';
  timestampTicket.messages.push(
    {id:2,sender_id:'account-B',from_staff:false,body:'Учебный ответ',created_at:'2026-12-02T03:40:00+05:00'},
    {id:3,sender_id:null,from_staff:false,body:'Системное без времени'},
    {id:4,sender_id:'account-B',from_staff:false,body:'Ответ без зоны',created_at:'2026-12-02T01:45:00'},
  );
  await finish('GET',thread,2,'resolve',timestampTicket);
  await page.getByText('PRIVATE-ACCOUNT-B').waitFor();
  for(const [width,height] of [[320,568],[1440,900]]){
    await page.setViewportSize({width,height});
    const timestamp=(body)=>page.locator('.msgs .msg').filter({hasText:body}).locator('time');
    const first=timestamp('PRIVATE-ACCOUNT-B');
    const own=timestamp('Учебный ответ');
    assert(await first.isVisible() && (await first.getAttribute('datetime'))==='2026-12-01T22:30:00.000Z' &&
      /2 дек.*01:30 МСК/.test(await first.innerText()), 'Incoming time must follow Moscow date, including midnight');
    assert(await own.isVisible() && (await own.getAttribute('datetime'))==='2026-12-01T22:40:00.000Z' &&
      /2 дек.*01:40 МСК/.test(await own.innerText()), 'Own message must show its actual Moscow time');
    for(const node of [first,own]){
      const box=await node.boundingBox();
      assert(box&&box.x>=0&&box.x+box.width<=width,'Visible timestamp must fit the viewport');
    }
    assert(await timestamp('Системное без времени').count()===0 && await timestamp('Ответ без зоны').count()===0,
      'Missing or ambiguous timestamps must not be invented');
  }
  await page.setViewportSize({width:390,height:844});
  assert((await page.evaluate(()=>window.__supportMock.listeners.length))===1,
    'A support thread must have exactly one real-time subscription');
  await page.evaluate(()=>window.__emitSupport({type:'support',ticketId:'ticket-1'}));
  await wait('GET',thread,4);
  await page.waitForTimeout(50);
  assert(await counts('GET',thread)===4,'One support event launched duplicate GETs');
  await finish('GET',thread,3,'resolve',ticket('PRIVATE-ACCOUNT-B'));

  const compose=page.getByRole('textbox',{name:'Сообщение поддержке'});
  await compose.fill('Message from B');
  await page.evaluate(()=>{
    const form=document.querySelector('.compose');
    form.requestSubmit();
    form.requestSubmit();
  });
  const postPath='/api/support/ticket-1/message-attempts';
  await wait('POST',postPath,1);
  assert(await counts('POST',postPath)===1,'Rapid repeat submitted two ticket messages');
  await finish('POST',postPath,0,'reject','timeout after processing');
  await page.waitForTimeout(30);
  assert(await compose.inputValue()==='Message from B','Failed POST discarded user draft');
  assert(await counts('POST',postPath)===1,'Failed POST was silently retried');

  await page.evaluate(()=>window.__setSupportMe({id:'account-C',roles:['client']}));
  await wait('GET',thread,5);
  await finish('GET',thread,4,'resolve',ticket('PRIVATE-ACCOUNT-C'));
  await page.getByText('PRIVATE-ACCOUNT-C').waitFor();
  assert(await compose.inputValue()==='', 'Draft from B leaked into account C');
  const closing=page.getByRole('button',{name:'Вопрос решён — закрыть'});
  await closing.evaluate(button=>{
    button.click();button.click();
  });
  const closePath='/api/support/ticket-1/close';
  await wait('POST',closePath,1);
  assert(await counts('POST',closePath)===1,'Double close made duplicate POST calls');
  await finish('POST',closePath,0,'resolve',ticket('PRIVATE-ACCOUNT-C','closed'));
  await wait('GET',thread,6);
  // A confirmed close must not reopen actions while the follow-up GET is delayed.
  await page.getByRole('button',{name:'Новое обращение'}).waitFor();
  assert(await closing.count()===0&&await compose.count()===0,'Confirmed closure still allows writes');
  await finish('GET',thread,5,'reject','refresh offline');
  await page.getByRole('button',{name:'Повторить обновление переписки'}).click();
  await wait('GET',thread,7);
  await finish('GET',thread,6,'resolve',ticket('PRIVATE-ACCOUNT-C','open'));
  await page.getByRole('button',{name:'Новое обращение'}).waitFor();
  assert(await closing.count()===0&&await compose.count()===0,'Stale read revived closed ticket actions');
  assert(await counts('POST',closePath)===1,'Closure unexpectedly repeated');

  // A successful earlier send cannot erase a newly typed draft.
  await page.evaluate(()=>window.__setSupportMe({id:'account-D',roles:['client']}));
  await wait('GET',thread,8);
  await finish('GET',thread,7,'resolve',ticket('PRIVATE-ACCOUNT-D'));
  await page.getByText('PRIVATE-ACCOUNT-D').waitFor();
  await compose.fill('First message');
  await page.locator('.compose button[type=submit]').click();
  await wait('POST',postPath,2);
  await compose.fill('Next draft while sending');
  const accepted=(n)=>page.evaluate(({path,n})=>({accepted:true,attemptId:window.__supportMock.pending.filter(row=>row.method==='POST'&&row.path===path)[n].body.attemptId}),{path:postPath,n});
  await finish('POST',postPath,1,'resolve',await accepted(1));
  await wait('GET',thread,9);
  await finish('GET',thread,8,'resolve',ticket('First message'));
  await page.getByText('First message',{exact:true}).waitFor();
  assert(await compose.inputValue()==='Next draft while sending','Successful old send discarded new draft');
  await page.locator('.compose button[type=submit]').click();
  await wait('POST',postPath,3);
  await finish('POST',postPath,2,'resolve',await accepted(2));
  await wait('GET',thread,10);
  await finish('GET',thread,9,'resolve',ticket('Next draft while sending'));
  await page.waitForFunction(()=>document.querySelector('.compose input')?.value==='');
  assert(await counts('POST',postPath)===3,'Unexpected duplicate send');

  // Staff queue status switch: an old open request cannot fill closed tab.
  await page.evaluate(()=>{
    window.__setSupportMe({id:'moderator-A',roles:['moderator']});
    window.__setSupportMode('moderator');window.__setSupportView('queue');
  });
  const supportPagePath=(staff,status,page=1,q='',overdue=false)=>(staff?'/api/admin/support/page':'/api/support/page')+'?'+new URLSearchParams({status,page:String(page),q,overdue:overdue?'1':'0'});
  const supportPage=(status,page,total,items)=>({status,page,pageSize:30,total,items,serverNow:'2026-12-01T12:00:00Z'});
  const openQueue=supportPagePath(true,'open'),closedQueue=supportPagePath(true,'closed');
  await wait('GET',openQueue,1);
  await page.getByRole('button',{name:'Закрытые'}).click();
  await wait('GET',closedQueue,1);
  await finish('GET',openQueue,0,'resolve',supportPage('open',1,1,[{id:'open-secret',number:55,topic:'OPEN-SECRET',status:'open'}]));
  assert(await page.getByText('OPEN-SECRET').count()===0,'Open ticket appeared in closed queue');
  await finish('GET',closedQueue,0,'resolve',supportPage('closed',1,1,[{id:'closed-case',number:56,topic:'CLOSED-CASE',status:'closed'}]));
  await page.getByText(/CLOSED-CASE/).waitFor();

  await page.getByRole('button',{name:'Открытые',exact:true}).click();
  await wait('GET',openQueue,2);
  const overdueRow={id:'overdue-old',number:12,topic:'OLD-OVERDUE',status:'open',first_pending:true,overdue:true,
    created_at:'2026-12-01T09:30:00Z',updated_at:'2026-12-01T09:30:00Z',sla_deadline_at:'2026-12-01T10:30:00Z'};
  await finish('GET',openQueue,1,'resolve',supportPage('open',1,206,[overdueRow]));
  await page.getByText('Найдено: 206 · страница 1 из 7',{exact:true}).waitFor();
  await page.getByText('Просрочено',{exact:true}).waitFor();
  await page.getByText('Первый ответ: ожидание 2 ч 30 мин',{exact:true}).waitFor();
  await page.getByRole('checkbox',{name:'Только просроченные'}).check();
  const duePath=supportPagePath(true,'open',1,'',true);
  await wait('GET',duePath,1);
  await finish('GET',duePath,0,'resolve',supportPage('open',1,1,[overdueRow]));
  await page.getByText('Найдено: 1 · страница 1 из 1',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Закрытые',exact:true}).click();
  await wait('GET',closedQueue,2);
  await finish('GET',closedQueue,1,'resolve',supportPage('closed',1,206,[{id:'new-closed',number:99,topic:'NEW-CLOSED',status:'closed'}]));
  await page.getByText('Найдено: 206 · страница 1 из 7',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Следующая страница'}).click();
  const secondClosed=supportPagePath(true,'closed',2);
  await wait('GET',secondClosed,1);
  await page.getByRole('searchbox',{name:'Номер обращения, заявки или доставки'}).fill('12');
  await page.getByRole('button',{name:'Найти',exact:true}).click();
  const searchClosed=supportPagePath(true,'closed',1,'12');
  await wait('GET',searchClosed,1);
  await finish('GET',searchClosed,0,'resolve',supportPage('closed',1,1,[{id:'archive-old',number:12,topic:'ARCHIVE-OLD',status:'closed'}]));
  await page.getByText(/ARCHIVE-OLD/).waitFor();
  await finish('GET',secondClosed,0,'resolve',supportPage('closed',2,206,[{id:'late-page',number:99,topic:'LATE-PAGE',status:'closed'}]));
  assert(await page.getByText(/LATE-PAGE/).count()===0,'Late page replaced current search');
  await page.evaluate(()=>{window.__setSupportView('list');});
  const personalOpen=supportPagePath(false,'open');
  await wait('GET',personalOpen,1);
  await finish('GET',personalOpen,0,'resolve',supportPage('open',1,1,[overdueRow]));
  await page.getByText(/OLD-OVERDUE/).waitFor();
  await page.evaluate(()=>window.__setSupportMe({id:'moderator-new',roles:['moderator']}));
  await wait('GET',personalOpen,2);
  assert(await page.getByText(/OLD-OVERDUE/).count()===0,'Previous account personal list leaked');
  await finish('GET',personalOpen,1,'resolve',supportPage('open',1,0,[]));
  await page.getByText('Найдено: 0 · страница 1 из 1',{exact:true}).waitFor();

  // New support request text must not cross identities.
  await page.evaluate(()=>window.__setSupportView('new'));
  await wait('GET','/api/support/topics',1);
  await finish('GET','/api/support/topics',0,'resolve',['Другое']);
  await page.getByRole('button',{name:'Другое'}).click();
  await page.getByRole('textbox',{name:'Описание проблемы'}).fill('Private moderator draft');
  await page.evaluate(()=>window.__setSupportMe({id:'moderator-B',roles:['moderator']}));
  await wait('GET','/api/support/topics',2);
  assert(await page.getByRole('textbox',{name:'Описание проблемы'}).inputValue()==='',
    "A previous user's new-ticket draft survived account switch");
  await finish('GET','/api/support/topics',1,'resolve',['Другое']);
  await page.getByRole('button',{name:'Другое'}).click();
  await page.getByRole('textbox',{name:'Описание проблемы'}).fill('Late support request by B');
  await page.getByRole('button',{name:'Отправить'}).click();
  await wait('POST','/api/support',1);
  const originalHash=await page.evaluate(()=>location.hash);
  await page.evaluate(()=>window.__setSupportMe({id:'moderator-C',roles:['moderator']}));
  await wait('GET','/api/support/topics',3);
  await finish('POST','/api/support',0,'resolve',{id:'foreign-support-ticket'});
  await page.waitForTimeout(40);
  assert(await page.evaluate(()=>location.hash)===originalHash,
    'Late previous-account ticket creation redirected the new user');
  await finish('GET','/api/support/topics',2,'resolve',['Другое']);

  // Standalone technical reports: unknown capability must never silently fall back.
  const capability='/api/support/technical-capability', technicalPath='/api/support/technical-report';
  const topicButton=page.getByRole('button',{name:'Не работает приложение'});
  const reportText=page.getByRole('textbox',{name:'Описание проблемы'});
  const send=page.getByRole('button',{name:'Отправить',exact:true});
  await page.evaluate(()=>{window.__setSupportMode('client');window.__setSupportMe({id:'technical-A',roles:['client']});});
  await wait('GET','/api/support/topics',4);
  await wait('GET',capability,4);
  await finish('GET','/api/support/topics',3,'resolve',['Не работает приложение']);
  await topicButton.click();await reportText.fill('Synthetic technical issue');
  assert(await send.isDisabled(),'Unknown capability permits unsafe fallback');
  await finish('GET',capability,3,'reject','offline');
  await page.getByRole('button',{name:'Повторить проверку'}).click();
  await wait('GET',capability,5);
  await finish('GET',capability,4,'resolve',{enabled:true});
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Отправить'&&!b.disabled));
  // Older WebViews can have a CSPRNG without randomUUID. Missing both
  // must not send anything; restoring the CSPRNG alone must allow a retryable submission.
  await page.evaluate(()=>{
    const proto=Crypto.prototype;
    const randomBytes=Object.getOwnPropertyDescriptor(proto,'getRandomValues');
    window.__restoreSupportRandomBytes=()=>Object.defineProperty(proto,'getRandomValues',randomBytes);
    for(const name of ['randomUUID','getRandomValues'])
      Object.defineProperty(proto,name,{configurable:true,value:undefined});
  });
  await send.click();
  await page.getByText('Безопасная отправка недоступна в этом браузере.',{exact:true}).waitFor();
  assert(await counts('POST',technicalPath)===0,'Report was sent without secure randomness');
  await page.evaluate(()=>window.__restoreSupportRandomBytes());
  await send.evaluate(b=>{b.click();b.click();});
  await wait('POST',technicalPath,1);
  assert(await counts('POST',technicalPath)===1,'Double tap created duplicate report requests');
  const first=await page.evaluate(p=>window.__supportMock.calls.find(x=>x.method==='POST'&&x.path===p).body,technicalPath);
  assert(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(first.reportKey)&&first.text==='Synthetic technical issue','Invalid report key or text');
  await finish('POST',technicalPath,0,'reject','uncertain response');
  const retry=page.getByRole('button',{name:'Повторить отправку',exact:true});
  await retry.waitFor();
  assert(await reportText.isDisabled()&&await topicButton.isDisabled(),'Uncertain report draft is editable');
  await retry.click();await wait('POST',technicalPath,2);
  const second=await page.evaluate(p=>window.__supportMock.calls.filter(x=>x.method==='POST'&&x.path===p)[1].body,technicalPath);
  assert(JSON.stringify(first)===JSON.stringify(second),'Retry changed the report key or text');
  const beforeSwitch=await page.evaluate(()=>location.hash);
  await page.evaluate(()=>window.__setSupportMe({id:'technical-B',roles:['client']}));
  await wait('GET','/api/support/topics',5);await wait('GET',capability,6);
  await finish('POST',technicalPath,1,'resolve',{id:'12345678-1234-4234-8234-123456789012'});
  assert(await reportText.inputValue()==='', 'Technical draft leaked to another account');
  assert(await page.evaluate(()=>location.hash)===beforeSwitch,'Stale technical retry navigated another account');
  await finish('GET','/api/support/topics',4,'resolve',['Не работает приложение']);
  await finish('GET',capability,5,'resolve',{enabled:false});
  await topicButton.click();await reportText.fill('Legacy technical issue');await send.click();
  await wait('POST','/api/support',2);
  assert(await counts('POST',technicalPath)===2,'Disabled capability used new technical endpoint');
  await finish('POST','/api/support',1,'resolve',{id:'12345678-1234-4234-8234-123456789013'});
  // The notifications screen must forget A's cached private inbox.
  await page.evaluate(()=>{
    window.__setSupportMe({id:'account-A',roles:['client']});
    window.__setSupportMode('client');window.__setSupportView('notifications');
  });
  const notifications='/api/me/notifications';
  await wait('GET',notifications,1);
  await finish('GET',notifications,0,'resolve',{unread:1,items:[{
    id:5,kind:'support',title:'SECRET-NOTIFICATION-A',body:'A private alert',
    created_at:'2026-11-24',read_at:null,data:{ticketId:'ticket-1'}
  }]});
  await page.getByText('SECRET-NOTIFICATION-A').waitFor();
  await page.evaluate(()=>window.__setSupportMe({id:'account-B',roles:['client']}));
  await wait('GET',notifications,2);
  assert(await page.getByText('SECRET-NOTIFICATION-A').count()===0,
    'Old notification was visible after switching accounts');
  await finish('GET',notifications,1,'resolve',{unread:0,items:[]});
  await page.getByText('Пока ничего').waitFor();
  // A notification read may finish after logout. Its old navigation must NOT
  // move the new user to the previous account's private order or ticket.
  await page.evaluate(()=>window.__setSupportMe({id:'account-D',roles:['client']}));
  await wait('GET',notifications,3);
  await finish('GET',notifications,2,'resolve',{unread:1,items:[{
    id:6,kind:'support',title:'Previous account alert',body:'Private',
    created_at:'2026-11-24',read_at:null,data:{ticketId:'previous-owner-ticket'},
  }]});
  await page.getByRole('button',{name:/Уведомление: Previous account alert/}).click();
  await wait('POST','/api/me/notifications/6/read',1);
  await page.waitForFunction(()=>location.hash==='#/support/previous-owner-ticket');
  const notificationHash=await page.evaluate(()=>location.hash);
  await page.evaluate(()=>{window.__setSupportMe({id:'account-E',roles:['client']});location.hash='#/notifications';});
  await wait('GET',notifications,4);
  await finish('POST','/api/me/notifications/6/read',0,'resolve',{ok:true});
  await page.waitForTimeout(40);
  assert(notificationHash==='#/support/previous-owner-ticket'&&await page.evaluate(()=>location.hash)==='#/notifications',
    'Late old-account notification navigated the new account to a private ticket');
  await finish('GET',notifications,3,'resolve',{unread:0,items:[]});
  // The always-mounted header must not reuse an earlier actor's count.
  const badgePath=notifications+'?limit=1';
  await page.evaluate(()=>window.__setSupportView('badge'));
  await wait('GET',badgePath,1);
  await finish('GET',badgePath,0,'resolve',{unread:17,items:[]});
  const badge=page.getByLabel('Непрочитанные');
  await page.waitForFunction(()=>document.querySelector('output')?.textContent==='17');
  await page.evaluate(()=>{
    for(const type of ['announcement','support','order_status','support'])
      window.__emitSupport({type});
  });
  await wait('GET',badgePath,2);
  assert(await counts('GET',badgePath)===2,'A burst of events created duplicate badge GETs');
  await page.evaluate(()=>window.__setSupportMe({id:'account-F',roles:['client']}));
  await wait('GET',badgePath,3);
  assert(await badge.innerText()==='0','Old account count exposed during new login');
  await finish('GET',badgePath,1,'resolve',{unread:99,items:[]});
  await finish('GET',badgePath,2,'resolve',{unread:2,items:[]});
  await page.waitForFunction(()=>document.querySelector('output')?.textContent==='2');
  await page.evaluate(()=>window.dispatchEvent(new Event('traksos:notifications-read')));
  await wait('GET',badgePath,4);
  await finish('GET',badgePath,3,'reject','offline badge');
  assert(await badge.innerText()==='2','Failed refresh incorrectly cleared confirmed count');
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await wait('GET',badgePath,5);
  await finish('GET',badgePath,4,'resolve',{unread:0,items:[]});
  await page.waitForFunction(()=>document.querySelector('output')?.textContent==='0');
  // A delivery reference is obtained from the assigned job, never a URL number.
  const deliveryId='12345678-1234-4234-8234-123456789099';
  const deliveryPath='/api/courier/jobs/'+deliveryId;
  await page.evaluate(id=>{
    location.hash='#/support/new?delivery='+id+'&number=999';
    window.__setSupportMe({id:'courier-A',roles:['courier']});
    window.__setSupportMode('courier');window.__setSupportView('new');
  },deliveryId);
  await wait('GET',deliveryPath,1);
  await wait('GET','/api/support/topics',6);
  await finish('GET','/api/support/topics',5,'resolve',['Проблема с доставкой','Другое']);
  const deliveryTopic=page.getByRole('button',{name:'Проблема с доставкой',exact:true});
  await deliveryTopic.waitFor();
  assert(await deliveryTopic.getAttribute('aria-pressed')==='true','Delivery topic not preselected');
  await reportText.fill('Учебное обращение по доставке');
  assert(await send.isDisabled(),'Unverified delivery permits submission');
  await finish('GET',deliveryPath,0,'reject','forbidden');
  await page.getByText('Не удалось подтвердить доступ к доставке. Отправка недоступна.').waitFor();
  assert(await send.isDisabled(),'Denied delivery permits submission');
  await page.getByRole('button',{name:'Повторить проверку доставки'}).click();
  await wait('GET',deliveryPath,2);
  await finish('GET',deliveryPath,1,'resolve',{id:deliveryId,orderNumber:721});
  await page.getByText('Обращение по доставке №721',{exact:true}).waitFor();
  assert(await page.getByRole('link',{name:/Вернуться к доставке/}).getAttribute('href')==='#/courier/jobs/'+deliveryId,'Wrong delivery return');
  await send.click();
  await wait('POST','/api/support',3);
  const deliveryPost=await page.evaluate(()=>window.__supportMock.calls.filter(x=>x.method==='POST'&&x.path==='/api/support').at(-1).body);
  assert(deliveryPost.deliveryId===deliveryId&&deliveryPost.topic==='Проблема с доставкой'&&!('orderId' in deliveryPost)&&!('number' in deliveryPost),'Delivery context mixed with repair order or untrusted number');
  await finish('POST','/api/support',2,'resolve',{id:'12345678-1234-4234-8234-123456789098'});
  await page.waitForFunction(()=>location.hash==='#/support/12345678-1234-4234-8234-123456789098');
  const deliveryTicket={...ticket('Учебная переписка'),topic:'Проблема с доставкой',delivery:{id:deliveryId,number:721}};
  await page.evaluate(()=>window.__setSupportView('thread'));
  const courierThreadCount=await counts('GET',thread);
  await wait('GET',thread,11);
  await finish('GET',thread,10,'resolve',deliveryTicket);
  await page.getByText(/доставка №721/).waitFor();
  assert(await page.getByRole('link',{name:'Вернуться к доставке'}).getAttribute('href')==='#/courier/jobs/'+deliveryId,'Courier thread loses delivery');
  await page.evaluate(()=>{window.__setSupportMe({id:'moderator-delivery',roles:['moderator']});window.__setSupportMode('moderator');});
  await wait('GET',thread,12);
  await finish('GET',thread,11,'resolve',deliveryTicket);
  await page.getByText(/доставка №721/).waitFor();
  assert(await page.getByRole('link',{name:'Вернуться к доставке'}).count()===0,'Staff offered courier-only route');
  // QA24H: stale read disables closure, keeps draft on external closure,
  // and a malformed successful response remains a local retryable error.
  let threadIndex=await counts('GET',thread);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await wait('GET',thread,threadIndex+1);
  await finish('GET',thread,threadIndex,'resolve',{...deliveryTicket,messages:null});
  await page.getByText('Не удалось обновить переписку.',{exact:false}).waitFor();
  assert(await page.getByRole('button',{name:'Закрыть обращение'}).isDisabled(),'Stale thread permits close');
  await compose.fill('Неотправленный текст');
  threadIndex=await counts('GET',thread);
  await page.getByRole('button',{name:'Повторить обновление переписки'}).click();
  await wait('GET',thread,threadIndex+1);
  await finish('GET',thread,threadIndex,'resolve',{...deliveryTicket,status:'closed'});
  const preserved=page.getByRole('textbox',{name:'Неотправленный черновик'});
  await preserved.waitFor();
  assert(await preserved.inputValue()==='Неотправленный текст','External close discarded draft');

  // Retain focus and rows during background reads; the same tab is a no-op.
  await page.evaluate(()=>{window.__setSupportView('list');});
  let listIndex=await counts('GET',personalOpen);
  await wait('GET',personalOpen,listIndex||1);
  // Wait for this newly mounted list; its preceding fixture requests are complete.
  if(listIndex===2){await wait('GET',personalOpen,3);listIndex=3;}
  await finish('GET',personalOpen,listIndex-1,'resolve',supportPage('open',1,65,[overdueRow]));
  const row=page.getByRole('link',{name:/OLD-OVERDUE/});
  await row.waitFor();await row.focus();
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await wait('GET',personalOpen,listIndex+1);
  assert(await row.count()===1&&await row.evaluate(el=>document.activeElement===el),'Background read removed focused row');
  await finish('GET',personalOpen,listIndex,'resolve',supportPage('open',1,65,[overdueRow]));
  await page.waitForFunction(()=>!document.body.textContent.includes('Обновляем список'));
  assert(await row.evaluate(el=>document.activeElement===el),'Unchanged row lost focus after refresh');
  await page.getByRole('checkbox',{name:'Только просроченные'}).check();
  const personalDue=supportPagePath(false,'open',1,'',true);
  await wait('GET',personalDue,1);
  await finish('GET',personalDue,0,'resolve',supportPage('open',1,65,[overdueRow]));
  await page.getByText('Найдено: 65 · страница 1 из 3').waitFor();
  await page.getByRole('button',{name:'Открытые',exact:true}).click();
  assert(await page.getByRole('checkbox',{name:'Только просроченные'}).isChecked(),'Same tab reset overdue filter');
  await page.getByRole('button',{name:'Следующая страница'}).click();
  const personalDue2=supportPagePath(false,'open',2,'',true);
  await wait('GET',personalDue2,1);
  await finish('GET',personalDue2,0,'reject','unavailable page');
  await page.getByText('Не удалось загрузить обращения',{exact:true}).waitFor();
  assert(await page.getByText('Не удалось загрузить обращения',{exact:true}).evaluate(el=>document.activeElement===el),'Page failure left focus on body');
  await page.getByRole('button',{name:'Предыдущая страница'}).click();
  await wait('GET',personalDue,2);
  await finish('GET',personalDue,1,'resolve',supportPage('open',1,65,[overdueRow]));
  await page.getByText('Найдено: 65 · страница 1 из 3').waitFor();
  const search=page.getByRole('searchbox',{name:'Номер обращения, заявки или доставки'});
  await search.fill('00012');await page.getByRole('button',{name:'Найти',exact:true}).click();
  const normalized=supportPagePath(false,'open',1,'12',true);
  await wait('GET',normalized,1);
  await finish('GET',normalized,0,'resolve',supportPage('open',1,1,[overdueRow]));
  await page.getByText('Найдено: 1 · страница 1 из 1').waitFor();
  await search.fill('');
  await wait('GET',personalDue,3);
  await finish('GET',personalDue,2,'resolve',supportPage('open',1,65,[overdueRow]));
  await page.getByText('Найдено: 65 · страница 1 из 3').waitFor();

  // A malformed topics response offers local recovery; definitive 400 unlocks
  // a technical report while an ambiguous response keeps its original key.
  let topicsIndex=await counts('GET','/api/support/topics');
  let capabilityIndex=await counts('GET',capability);
  await page.evaluate(()=>{location.hash='#/support/new';window.__setSupportMe({id:'qa24h-client',roles:['client']});window.__setSupportMode('client');window.__setSupportView('new');});
  await wait('GET','/api/support/topics',topicsIndex+1);
  await wait('GET',capability,capabilityIndex+1);
  await finish('GET','/api/support/topics',topicsIndex,'resolve',{invalid:true});
  await finish('GET',capability,capabilityIndex,'resolve',{enabled:true});
  await page.getByRole('button',{name:'Повторить загрузку тем'}).click();
  await wait('GET','/api/support/topics',topicsIndex+2);
  await finish('GET','/api/support/topics',topicsIndex+1,'resolve',['Не работает приложение','Другое']);
  await topicButton.click();await reportText.fill('Исправляемый учебный отчёт');
  let reportIndex=await counts('POST',technicalPath);
  await send.click();await wait('POST',technicalPath,reportIndex+1);
  await finish('POST',technicalPath,reportIndex,'reject',{status:400,message:'Invalid report'});
  await page.getByText('Запрос отклонён. Исправьте данные и отправьте снова.').waitFor();
  assert(!await reportText.isDisabled()&&!await topicButton.isDisabled(),'Definitive rejection locked draft');
  assert(await reportText.inputValue()==='Исправляемый учебный отчёт','Definitive rejection discarded draft');
  const ordinaryPath='/api/support';const ordinary=page.getByRole('button',{name:'Другое',exact:true});
  await ordinary.click();await reportText.fill('Учебное обычное обращение');
  const ordinaryIndex=await counts('POST',ordinaryPath);
  await send.click();await wait('POST',ordinaryPath,ordinaryIndex+1);
  await finish('POST',ordinaryPath,ordinaryIndex,'reject',{status:400,message:'Invalid report'});
  await page.waitForFunction(()=>!document.querySelector('textarea')?.disabled);
  assert(await reportText.inputValue()==='Учебное обычное обращение','Definitive ordinary rejection discarded draft');
  await send.click();await wait('POST',ordinaryPath,ordinaryIndex+2);
  await finish('POST',ordinaryPath,ordinaryIndex+1,'resolve',{accepted:true});
  await page.getByText('Подтверждение не получено. Проверьте список обращений перед новой отправкой.',{exact:true}).waitFor();
  assert(await reportText.isDisabled()&&await ordinary.isDisabled()&&await send.isDisabled(),'Unconfirmed ordinary receipt permits duplicate send');
  assert(await reportText.inputValue()==='Учебное обычное обращение','Unconfirmed ordinary receipt discarded draft');
  assert(await page.getByRole('link',{name:'К списку обращений',exact:true}).getAttribute('href')==='#/support');
  assert(await counts('POST',ordinaryPath)===ordinaryIndex+2,'Ordinary request was automatically resent');
  console.log('PASS ordinary support uncertain receipt retains draft and blocks resend');
  assert(errors.length===0,'React runtime errors: '+errors.join('; '));
  console.log('PASS: support thread, drafts, status filter, notifications and double POST scoped to account');

  // A retry after a confirmed network failure must reuse the actual attempt.
  {
  await page.reload();
  await page.addScriptTag({content:js});
  await wait('GET',thread,1);
  await finish('GET',thread,0,'resolve',ticket('Учебная переписка'));
  await compose.fill('Сообщение с потерянной квитанцией');
  await page.getByRole('button',{name:'Отправить сообщение'}).click();
  await wait('POST',postPath,1);
  const payloads=()=>page.evaluate(path=>window.__supportMock.pending.filter(row=>row.method==='POST'&&row.path===path).map(row=>row.body),postPath);
  const first=(await payloads())[0];
  assert(typeof first.attemptId==='string'&&first.attemptId.length===36,'Expected a scoped UUID for the send');
  await finish('POST',postPath,0,'reject','connection lost after writing message');
  await page.getByText(/Подтверждение не получено/).waitFor();
  assert(await compose.inputValue()===first.body&&await counts('POST',postPath)===1,'Unknown delivery must not clear draft or retry automatically');
  await page.getByRole('button',{name:'Отправить сообщение'}).click();
  await wait('POST',postPath,2);
  assert(JSON.stringify((await payloads())[1])===JSON.stringify(first),'Manual retry must carry exactly the first identity');
  await finish('POST',postPath,1,'resolve',{accepted:true,attemptId:crypto.randomUUID()});
  await page.getByText(/Подтверждение не получено/).waitFor();
  assert(await compose.inputValue()===first.body,'Wrong receipt must not clear draft');
  await page.getByRole('button',{name:'Отправить сообщение'}).click();
  await wait('POST',postPath,3);
  assert(JSON.stringify((await payloads())[2])===JSON.stringify(first),'A wrong receipt cannot change the identity');
  await finish('POST',postPath,2,'resolve',{accepted:true,attemptId:first.attemptId});
  await wait('GET',thread,2);
  await finish('GET',thread,1,'resolve',ticket(first.body));
  await page.getByText(first.body,{exact:true}).waitFor();
  assert(await compose.inputValue()==='', 'Only the matching receipt clears the draft');
  await compose.fill(first.body);
  await page.getByRole('button',{name:'Отправить сообщение'}).click();
  await wait('POST',postPath,4);
  const latest=(await payloads())[3];
  assert(latest.body===first.body&&latest.attemptId!==first.attemptId,'A deliberate second message gets a new identity');
  await finish('POST',postPath,3,'resolve',{accepted:true,attemptId:latest.attemptId});
  await wait('GET',thread,3);
  await finish('GET',thread,2,'resolve',ticket(latest.body));
  assert(errors.length===0,'React runtime errors in retry scenario');
  console.log('PASS explicit safe retry, rejected wrong receipt, and intentional repeat with fresh identity');
  }

  // Existing detail read only: server SLA fields are authoritative, not messages or local time.
  {
    await page.reload();
    await page.addScriptTag({content:js});
    await wait('GET',thread,1);
    const deadline='2026-11-24T01:00:00Z';
    const pending={...ticket('Учебное ожидание'),slaDeadlineAt:deadline,firstStaffReplyAt:null,slaOverdueAt:null};
    pending.messages.push(
      {id:2,sender_id:'account-A',from_staff:false,body:'Учебный текст клиента'},
      {id:3,sender_id:null,from_staff:false,body:'Системное уведомление'}
    );
    await finish('GET',thread,0,'resolve',pending);
    const sla=page.locator('[data-support-first-reply]');
    await sla.filter({hasText:'Ожидаем первый ответ специалиста до'}).waitFor();
    assert(await sla.locator('time').getAttribute('datetime')==='2026-11-24T01:00:00.000Z','Deadline must come from the server');
    const refresh=async(value)=>{
      const index=await counts('GET',thread);
      await page.evaluate(()=>window.dispatchEvent(new Event('online')));
      await wait('GET',thread,index+1);
      await finish('GET',thread,index,'resolve',value);
      await page.getByText(value.messages[0].body,{exact:true}).waitFor();
    };
    const overdue={...pending,messages:[{...pending.messages[0],body:'Учебная просрочка'}],slaOverdueAt:'2026-11-24T01:01:00Z'};
    await refresh(overdue);
    await sla.filter({hasText:'Срок первого ответа превышен'}).waitFor();
    let index=await counts('GET',thread);
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await wait('GET',thread,index+1);
    await finish('GET',thread,index,'reject','offline SLA refresh');
    await sla.filter({hasText:'Последнее полученное состояние:'}).waitFor();
    await refresh({...overdue,messages:[{...pending.messages[0],body:'Учебный поздний ответ'}],firstStaffReplyAt:'2026-11-24T01:15:00Z'});
    await sla.filter({hasText:'Первый ответ специалиста получен'}).waitFor();
    assert(await sla.locator('time').getAttribute('datetime')==='2026-11-24T01:15:00.000Z','Historical overdue must not mask a received reply');
    assert(!(await sla.innerText()).includes('Последнее полученное состояние:'),'Fresh read still labelled cached');
    await refresh({...pending,messages:[{...pending.messages[0],body:'Учебный неполный ответ'}],firstStaffReplyAt:'invalid'});
    assert(await sla.count()===0,'Malformed reply timestamp must not be shown as waiting');
    await refresh({...ticket('Учебное закрытие','closed'),slaDeadlineAt:deadline,firstStaffReplyAt:null,slaOverdueAt:'2026-11-24T01:01:00Z'});
    assert(await sla.count()===0,'Closed ticket must not show active SLA');
    assert(await page.evaluate(()=>window.__supportMock.calls.length===6&&window.__supportMock.calls.every(call=>call.method==='GET'&&call.path==='/api/support/ticket-1')),'SLA display made an additional operation');
    assert(errors.length===0,'React runtime errors in SLA scenario');
    console.log('PASS support SLA pending, overdue, cached, received, malformed and closed states');
  }
} finally {await browser.close();}

await import('./support-return-and-close-20261213.mjs');
