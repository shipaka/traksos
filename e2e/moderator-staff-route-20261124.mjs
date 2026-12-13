// PR #274: real staff case and support React pages, with isolated data stubs.
// Tests moderator navigation and admin-only shortcuts without backend mutation.
import { build } from 'esbuild';
import { chromium } from 'playwright';

const stubs={
  '../api.ts': [
    'export function fmtTime(value){return String(value||"—");}',
    'export function fmtPhone(value){return String(value||"—");}',
    'export function rub(value){return String(value||0)+" ₽";}',
    'export function get(path){if(path==="/api/mod/cases/case-1")return Promise.resolve(window.__caseData);return Promise.resolve({});}',
    'export function post(path,body){if(path.startsWith("/api/mod/cases/")){(window.__modWrites??=[]).push({path,body});if(path.endsWith("/decide"))return Promise.reject(new ApiError(400,"invalid","Учебная ошибка пояснения"));if(path.endsWith("/reopen")){window.__caseData={...window.__caseData,status:"open"};return Promise.resolve(window.__caseData);}}return Promise.resolve({});}',
    'export function getToken(){return "synthetic-staff-session";}',
    'export function getSessionEpoch(){return window.__staffSessionEpoch??0;}',
    'export class ApiError extends Error{constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}',
    'export function onEvent(){return ()=>{};}'
  ].join('\n'),
  '../dict.ts': 'export const SERVICES={};',
  '../ui.tsx': [
    'export function useMe(){return {mode:window.__mode,me:{id:"staff-1"}};}',
    'export function useToast(){return value=>{(window.__fixtureToasts??=[]).push(value);};}',
    'export function useLoad(){return {data:window.__view==="case"?window.__caseData:window.__supportUnavailable?null:window.__supportData,',
    ' error:window.__supportError||null,reload:async()=>{},setData:()=>{}};}',
    'export function useAction(){return {busy:false,run:async(fn)=>fn()};}',
    'export function Back({to,label}){return <a data-testid="staff-back" href={"#/"+to}>{label||"Назад"}</a>;}',
    'export function Loading(){return <p>Загрузка</p>;}',
    'export function go(path){window.__lastGo=path;}'
  ].join('\n')
};
const output=await build({
  stdin:{contents:[
    "import React from 'react';",
    "import {createRoot} from 'react-dom/client';",
    "import {ModCase} from './web/src/screens/moderation.tsx';",
    "import {SupportThread} from './web/src/screens/support.tsx';",
    "const root=createRoot(document.getElementById('root'));",
    "window.__caseData={id:'case-1',kindName:'Спор',number:17,title:'Заявка',createdAt:'now',",
    "status:'resolved',decisionName:'Решено',decidedAt:'now',decisions:{},log:[],",
    "target:{id:'target-1',name:'Водитель',status:'active'}};",
    "window.__supportData={number:99,topic:'Тест обращения',createdAt:'now',status:'open',",
    "messages:[],author:{id:'target-1',name:'Водитель'},",
    "entry:{id:123,amount:50000,kind:'earning',created_at:'now'}};",
    "window.__renderStaff=(mode,view)=>{window.__mode=mode;window.__view=view;",
    "root.render(view==='case' ? React.createElement(ModCase,{id:'case-1',key:mode+view})",
    ":React.createElement(SupportThread,{id:'ticket-1',key:mode+view}));};",
    "window.__renderStaff('moderator','case');"
  ].join('\n'),resolveDir:process.cwd(),sourcefile:'moderator-staff-test.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'staff-route-api-stub',setup(b){
    b.onResolve({filter:/./},args=>{
      if(Object.hasOwn(stubs,args.path))return {path:args.path,namespace:'staff-api-stub'};
    });
    b.onLoad({filter:/./,namespace:'staff-api-stub'},args=>({
      resolveDir:process.cwd(),
      contents:stubs[args.path],loader:args.path==='../ui.tsx'?'tsx':'js'
    }));
  }}]
});
const js=output.outputFiles[0]?.text;
if(!js)throw Error('No React bundle generated');
const browser=await chromium.launch();
const assert=(condition,message)=>{if(!condition)throw Error(message)};
try {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:js});
  const change=async(mode,view)=>{
    await page.evaluate(([m,v])=>window.__renderStaff(m,v),[mode,view]);
    const returns=view==='case'?(mode==='admin'?'#/admin':'#/moderation/cases'):
      mode==='admin'?'#/admin/section/support':mode==='moderator'?'#/moderation/support':'#/support';
    await page.waitForFunction(href=>document.querySelector('[data-testid="staff-back"]')?.getAttribute('href')===href,returns);
    if(view==='case')await page.getByRole('heading',{name:'Спор №17',exact:true}).waitFor();
  };
  await change('moderator','case');
  assert(await page.getByTestId('staff-back').getAttribute('href')==='#/moderation/cases',
    'Moderator case should return to own queue');
  assert(await page.locator('a[href="#/admin/user/target-1"]').count()===0,
    'Moderator offered inaccessible admin user card');
  await change('admin','case');
  assert(await page.getByTestId('staff-back').getAttribute('href')==='#/admin',
    'Admin case return route regressed');
  assert(await page.locator('a[href="#/admin/user/target-1"]').count()===1,
    'Admin user card lost legitimate shortcut');

  await change('moderator','support');
  assert(await page.getByTestId('staff-back').getAttribute('href')==='#/moderation/support',
    'Moderator support return points to personal tickets');
  assert(await page.locator('a[href="#/admin/user/target-1"]').count()===0,
    'Moderator support offers inaccessible admin user card');
  assert(await page.getByRole('button',{name:'Закрыть обращение'}).count()===1,
    'Moderator must be treated as support staff');
  assert(await page.getByText('Операция №123').count()===0,
    'Moderator must not see restricted ledger amount');
  await change('admin','support');
  assert(await page.getByTestId('staff-back').getAttribute('href')==='#/admin/section/support',
    'Admin support direct-entry return must open the working queue');
  assert(await page.locator('a[href="#/admin/user/target-1"]').count()===1,
    'Admin support user-card action missing');
  assert(await page.getByText('Операция №123').count()===1,
    "Admin's existing ledger detail must remain visible");
  await change('client','support');
  assert(await page.getByTestId('staff-back').getAttribute('href')==='#/support',
    'Client support back link changed');
  assert(await page.getByRole('button',{name:'Вопрос решён — закрыть'}).count()===1,
    'Client action incorrectly relabelled as staff');
  // A direct-entry/reload fallback must also work before the thread is loaded
  // or when its GET fails. Staff must never be sent to a personal ticket list.
  for(const width of [320,1440]){
    await page.setViewportSize({width,height:900});
    for(const [mode,expected] of [['admin','#/admin/section/support'],['moderator','#/moderation/support'],['client','#/support']]){
      for(const error of [null,'Synthetic unavailable thread']){
        await page.evaluate(([mode,error])=>{
          window.__supportUnavailable=true;window.__supportError=error;
          window.__renderStaff(mode,'support');
        },[mode,error]);
        await page.getByText('Загрузка',{exact:true}).waitFor();
        assert(await page.getByTestId('staff-back').getAttribute('href')===expected,
          width+'px '+mode+' incorrect return during '+(error?'error':'loading'));
        assert(await page.getByRole('button',{name:'Повторить загрузку переписки'}).count()===(error?1:0),
          'Retry availability changed');
      }
    }
  }
  // QA24H-04-15/16/17: real moderation component, only fixture requests.
  for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
    await change('admin','support');
    await page.setViewportSize({width,height});
    await page.evaluate(()=>{
      history.replaceState(null,'','#/moderation/cases');
      location.hash='#/admin/case/case-1';
      window.__caseData={...window.__caseData,status:'open',decisions:{accept:'Принять решение'}};
      window.__modWrites=[];
    });
    await change('moderator','case');
    const note=page.getByPlaceholder('Коротко — стороны увидят');
    await note.waitFor();
    assert(await note.getAttribute('maxlength')==='1000','decision field has server limit');
    await note.fill('а'.repeat(1001));
    assert((await note.inputValue()).length===1000,'long pasted input is bounded');
    await note.fill('Учебное пояснение');
    await page.getByRole('button',{name:'Принять решение',exact:true}).click();
    const confirm=page.getByRole('button',{name:'Подтвердить и сохранить решение'});
    await confirm.waitFor();
    const decline=page.waitForEvent('dialog').then(async d=>{
      assert(d.message().includes('Несохранённое решение'),'draft warning');
      await d.dismiss();
    });
    await page.evaluate(()=>{location.hash='#/moderation/cases';});
    await decline;
    await page.waitForFunction(()=>location.hash==='#/admin/case/case-1');
    assert(await confirm.isVisible(),'cancelled navigation retains confirmation');
    assert(await note.inputValue()==='Учебное пояснение','cancelled navigation retains note');
    await confirm.click();
    await page.getByRole('alert').filter({hasText:'Учебная ошибка пояснения'}).waitFor();
    assert(await note.isEnabled(),'definite validation rejection restores input');
    assert(await note.inputValue()==='Учебное пояснение','rejection retains note');
    assert(await page.getByText('Требуется сверка действия',{exact:true}).count()===0,'400 is not uncertain');
    assert(await page.evaluate(()=>window.__modWrites.length)===1,'only one decision request');
    await note.fill('');
    await change('admin','support');
    await page.evaluate(()=>{window.__caseData={...window.__caseData,status:'resolved'};window.__modWrites=[];});
    await change('moderator','case');
    await page.getByRole('button',{name:'Вернуть в очередь',exact:true}).click();
    assert(await page.getByText('Вернуть дело №17 в очередь?',{exact:true}).isVisible(),'show case number before reopen');
    assert(await page.evaluate(()=>window.__modWrites.length)===0,'preview does not reopen');
    await page.getByRole('button',{name:'Отмена',exact:true}).click();
    assert(await page.evaluate(()=>window.__modWrites.length)===0,'cancel does not reopen');
    await page.getByRole('button',{name:'Вернуть в очередь',exact:true}).click();
    await page.getByRole('button',{name:'Подтвердить повторное открытие'}).click();
    await note.waitFor();
    assert(await page.evaluate(()=>window.__modWrites.length)===1,'one confirmed reopen');
    console.log('PASS moderation decision limit, draft guard, explicit reopen',width,height);
  }
  assert(!errors.length,'Browser errors: '+errors.join('; '));
  console.log('PASS: real staff React pages respect moderator/admin/client navigation');
} finally {
  await browser.close();
}
