// PR #274: real React/Chromium regression of approved role-scoped onboarding and
// simulated courier training. Only UI is bundled; network/API and live orders are
// never used. No production accounts, payments, or notifications.
import { build } from 'esbuild';
import { chromium } from 'playwright';

const uiStub = `
  import React from 'react';
  export function useMe(){return React.useContext(window.__trainingContext);}
  export function Back({to='',label='Назад'}){return <a href={'#/'+to}>← {label}</a>;}
`;
const bundle=await build({
  stdin:{contents:`
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {IntroInvitation,PlatformIntro} from './web/src/screens/platformIntro.tsx';
    import {ScenarioEncyclopedia,ScenarioLesson} from './web/src/screens/scenarioEncyclopedia.tsx';
    import {allowedScenario} from './web/src/screens/scenarioLibrary.ts';
    import {Help} from './web/src/screens/help.tsx';
    window.__trainingContext=React.createContext(null);
    window.__recommended=(role,id,index)=>allowedScenario(role,id)?.steps[index].choices.find(x=>x.recommended)?.label;
    function App(){
      const [current,setCurrent]=React.useState({
        userId:'CI-A',mode:'admin',roles:['admin'],page:'intro',caseId:'app-not-working'
      });
      window.__setTraining=(patch)=>setCurrent(old=>({...old,...patch}));
      const me={id:current.userId,roles:current.roles,owner_id:current.ownerId??null};
      return React.createElement(window.__trainingContext.Provider,{
        value:{me,mode:current.mode}
      },current.page==='intro'
        ? <><IntroInvitation userId={me.id} mode={current.mode} roles={me.roles}/><PlatformIntro/></>
        : current.page==='help'? <Help/> : <><ScenarioEncyclopedia/><ScenarioLesson id={current.caseId}/></>);
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `,resolveDir:process.cwd(),sourcefile:'training-role-entry.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'isolate-ui-only',setup(b){
    b.onResolve({filter:/^\.\.\/ui\.tsx$/},args=>({path:args.path,namespace:'training-ui-stub'}));
    b.onResolve({filter:/^(\.\/client\.tsx|\.\/economicsGuide\.tsx|\.\.\/api\.ts)$/},args=>{
      if(args.importer.endsWith('/help.tsx'))return {path:args.path,namespace:'training-help-stub'};
    });
    b.onLoad({filter:/./,namespace:'training-help-stub'},args=>({resolveDir:process.cwd(),loader:'tsx',contents:args.path==='./client.tsx'
      ?'export const usePrices=()=>({pricing:null});'
      :args.path==='./economicsGuide.tsx'
        ?'export function EconomicsGuide(){return <section aria-label="Учебные финансовые условия">Учебные финансовые условия</section>;}'
        :'export const rub=()=>"";'}));
    b.onLoad({filter:/./,namespace:'training-ui-stub'},()=>({resolveDir:process.cwd(),contents:uiStub,loader:'tsx'}));
  }}],
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
  const errors=[];const requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  // The one synthetic HTML navigation is a test fixture, not a service call.
  page.on('request',r=>{if(!r.isNavigationRequest())requests.push(r.url());});
  // about:blank is an opaque origin and forbids localStorage. Fulfil one
  // synthetic secure top-level page in Chromium so actual localStorage and
  // storage/focus events run without an HTTP server or a production request.
  const origin='https://training-ui.test';
  await page.route(origin+'/**',route=>route.fulfill({
    status:200,contentType:'text/html',
    body:'<!doctype html><html lang="ru"><body><div id="root"></div></body></html>',
  }));
  await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const change=async(patch)=>page.evaluate(patch=>window.__setTraining(patch),patch);

  // A dismissed administrator invitation must not hide a different user's
  // first-use prompt. A long admin course must not leak its index to a short
  // service/inspection course after switching workspaces.
  await page.getByRole('region',{name:'Знакомство с TrakSOS'}).waitFor();
  await page.getByRole('button',{name:'Не сейчас'}).click();
  for(let i=0;i<5;i++)await page.getByRole('button',{name:'Дальше',exact:true}).click();
  await page.getByRole('heading',{name:'Настройки'}).waitFor();
  await change({userId:'CI-B',mode:'service',roles:['service']});
  await page.getByRole('heading',{name:'Кабинет СТО'}).waitFor();
  await page.getByRole('region',{name:'Знакомство с TrakSOS'}).waitFor();
  if(!await page.getByText('Шаг 1 из 4').count())
    throw Error('Service course kept previous administrator index');
  await change({mode:'inspection',roles:['inspection']});
  await page.getByRole('heading',{name:'Рабочий кабинет'}).waitFor();
  if(!await page.getByText('Шаг 1 из 3').count())
    throw Error('Inspection course failed to reset step after switch');
  await change({mode:'courier',roles:['courier']});
  await page.getByRole('heading',{name:'Только ваши доставки'}).waitFor();
  await page.getByRole('button',{name:'2. Учебная заявка'}).click();
  await page.getByRole('heading',{name:'1. Назначена доставка'}).waitFor();
  await page.getByRole('button',{name:'Показать получение груза'}).click();
  await page.getByRole('heading',{name:'2. Груз получен'}).waitFor();
  if(await page.getByText('Вопрос о сроке ответа').count())
    throw Error('Courier still sees generic moderator/staff training');

  await change({userId:'CI-C',mode:'client',roles:['client']});
  await page.getByText('Обзор для роли «Клиент / владелец автопарка».',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Дальше',exact:true}).click();
  await page.getByRole('heading',{name:'Ваш транспорт'}).waitFor();
  await page.getByRole('link',{name:'Открыть раздел: Гараж'}).waitFor();

  // Hybrid roles and linked drivers use a single role resolver. Fictitious
  // practice data stays in mounted memory and never enters a service request.
  await change({userId:'CI-H',mode:'performer',roles:['master','tow']});
  await page.getByText('Обзор для роли «Выездной мастер».',{exact:false}).waitFor();
  await change({mode:'performer',roles:['tow']});
  await page.getByRole('button',{name:'2. Учебная заявка'}).click();
  await page.getByText(/Проверьте массу и габариты грузовика, тип погрузки/).waitFor();
  await change({userId:'CI-L',mode:'client',roles:['client'],ownerId:'fixture-owner'});
  await page.getByRole('button',{name:'2. Учебная заявка'}).click();
  await page.getByRole('button',{name:'Выбрать транспорт и описать проблему'}).click();
  await page.getByRole('button',{name:'Проверить учебную заявку'}).click();
  const description=page.locator('#demo-problem');
  await page.waitForFunction(()=>document.activeElement?.id==='demo-problem');
  if(await description.getAttribute('aria-invalid')!=='true')throw Error('Missing description invalid state');
  await description.fill('Учебный пример без личных данных');
  await page.getByRole('button',{name:'1. Знакомство с кабинетом'}).click();
  await page.getByRole('button',{name:'2. Учебная заявка'}).click();
  if(await description.inputValue()!=='Учебный пример без личных данных')throw Error('Mounted practice draft was lost');
  await change({ownerId:null});
  // Scenarios are scoped to the exact account/role; a cross-tab/local
  // completion is reflected while the encyclopedia is mounted.
  await page.evaluate(()=>localStorage.setItem('traksos.scenario.progress.v1.CI-A.owner','["app-not-working"]'));
  await change({page:'cases',userId:'CI-A',mode:'client',roles:['owner']});
  await page.getByRole('region',{name:'Энциклопедия ситуаций TrakSOS'}).waitFor();
  await page.locator('[aria-label^="Курсы пройдены: 1 из"]').waitFor();
  await change({userId:'CI-B',mode:'client',roles:['owner']});
  await page.locator('[aria-label^="Курсы пройдены: 0 из"]').waitFor();
  await change({mode:'courier',roles:['courier'],caseId:'app-not-working'});
  await page.getByRole('link',{name:/Курьер: код проверен/}).waitFor();
  await page.getByRole('link',{name:/Курьер: код вручения/}).waitFor();
  const courierCourses=await page.locator('.scenario-course-card').count();
  if(courierCourses<3)throw Error('Courier has no curated encyclopedia cases');

  // Switching case IDs while an answer/step is selected must remount all
  // per-case lesson state and prevent a previous answer becoming actionable.
  const first=await page.evaluate(()=>window.__recommended('courier','app-not-working',0));
  // The accessible button name also contains its shuffled ordinal. Match the
  // exact answer label within the actual decision button, not the ordinal.
  const answerButton=label=>page.locator('.scenario-decision-panel button.scenario-answer').filter({has:page.getByText(label,{exact:true})});
  if(!first)throw Error('Missing recommended answer for first courier step');
  await answerButton(first).click();
  await page.getByRole('button',{name:'Следующая ситуация'}).click();
  await page.getByText('Решение 2 из 3').waitFor();
  await page.waitForFunction(()=>document.activeElement?.matches('.scenario-decision-panel h2'));
  await change({caseId:'courier-code-handover'});
  await page.getByText('Решение 1 из 3').waitFor();
  if(await page.locator('.scenario-decision-panel .scenario-feedback').count())
    throw Error('Previous case response leaked into the next lesson');

  // Completing one safe scenario updates the encyclopedia immediately in
  // this tab, without making a single service request.
  for(let step=0;step<3;step++){
    const label=await page.evaluate(step=>window.__recommended('courier','courier-code-handover',step),step);
    if(!label)throw Error('Missing recommended answer for courier step '+step);
    await answerButton(label).click();
    await page.getByRole('button',{name:step===2?'Показать итог':'Следующая ситуация'}).click();
  }
  await page.getByText('Вы разобрали ситуацию').waitFor();
  await page.locator('[aria-label^="Курсы пройдены: 1 из"]').waitFor();
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('traksos.scenario.progress.v1.CI-B.courier')));
  if(!saved.includes('courier-code-handover'))throw Error('Courier completion was not stored in its own scope');

  await page.evaluate(()=>{
    localStorage.setItem('traksos.scenario.progress.v1.CI-B.courier',
      JSON.stringify(['courier-code-handover','courier-code-locked']));
    window.dispatchEvent(new Event('storage'));
  });
  await page.locator('[aria-label^="Курсы пройдены: 2 из"]').waitFor();

  await change({mode:'client',roles:['owner']});
  await page.getByText('Курс недоступен').waitFor();
  await page.locator('[aria-label^="Курсы пройдены: 0 из"]').waitFor();

  // Staff rehearsal uses the exact role-specific queue link, not the personal inbox.
  for(const [role,route] of [['admin','/admin/section/support'],['moderator','/moderation/support']]){
    await change({userId:'CI-SLA',mode:role,roles:[role],caseId:'admin-escalation'});
    await page.getByText('Решение 1 из 4').waitFor();
    for(let step=0;step<4;step++){
      const label=await page.evaluate(({role,step})=>window.__recommended(role,'admin-escalation',step),{role,step});
      if(!label)throw Error('Missing staff answer');
      await answerButton(label).click();
      await page.getByRole('button',{name:step===3?'Показать итог':'Следующая ситуация'}).click();
    }
    await page.getByText('Вы разобрали ситуацию').waitFor();
    const link=page.getByRole('link',{name:/Где это в настоящем кабинете:/});
    if(await link.getAttribute('href')!=='#'+route)throw Error('Incorrect staff queue CTA for '+role);
    await link.click();
    await page.waitForFunction(route=>location.hash==='#'+route,route);
  }
  await change({mode:'client',roles:['owner']});
  await page.getByText('Курс недоступен').waitFor();
  if(await page.getByRole('link',{name:/Где это в настоящем кабинете:/}).count())throw Error('Unrelated owner sees staff CTA');
  console.log('PASS staff training: admin and moderator queue links, unrelated owner denied');

  // #432 / #834-10: the real Help search has an explicit local reset.
  await change({page:'help',mode:'client',roles:['owner']});
  const search=page.getByRole('searchbox',{name:'Поиск по справке и ситуациям'});
  const clear=page.getByRole('button',{name:'Очистить поиск'});
  for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
    await page.setViewportSize({width,height});
    await search.fill('zzzzqa432nomatchzzzz');
    await page.getByText('В статьях и ситуациях совпадений нет.',{exact:false}).waitFor();
    if(await page.locator('.scenario-course-card').count())throw Error('Unrelated situations in empty search');
    if(await page.getByRole('region',{name:'Учебные финансовые условия'}).count())throw Error('Unrelated finance guide in empty search');
    if(await page.getByText('История приглашений и баллов',{exact:true}).count())throw Error('Unrelated referral guide in empty search');
    await clear.press('Enter');
    await page.waitForFunction(()=>document.activeElement?.type==='search'&&document.activeElement.value==='');
    await page.getByRole('region',{name:'Учебные финансовые условия'}).waitFor();
    await page.locator('.scenario-course-card').first().waitFor();
    if(await clear.count())throw Error('Reset still shown after clearing');
    // Match a role-specific scenario; the combined empty hint must not lie.
    await search.fill('Работа подтверждена, но оплата проверяется отдельно');
    await page.getByRole('link',{name:/Работа подтверждена, но оплата проверяется отдельно/}).waitFor();
    if(await page.getByText('В статьях и ситуациях совпадений нет.',{exact:false}).count())throw Error('False combined empty state');
    await clear.click();
    await page.waitForFunction(()=>document.activeElement?.type==='search'&&document.activeElement.value==='');
  }
  await change({mode:'service',roles:['service']});
  await search.fill('Уведомление о проверке СТО');
  await page.getByText('Уведомление о проверке СТО',{exact:true}).waitFor();
  await page.getByText(/Если вид старой проверки не определён, останьтесь в истории/).waitFor();
  await change({mode:'client',roles:['owner']});
  await page.getByText('В статьях и ситуациях совпадений нет.',{exact:false}).waitFor();
  if(await page.getByText('Уведомление о проверке СТО',{exact:true}).count())throw Error('Station help leaked into owner role');
  if(await page.getByRole('link',{name:/СТО: открыть результат проверки из уведомления/}).count())throw Error('Station course leaked into owner role');
  if(errors.length)throw Error('Runtime error: '+errors.join('; '));
  if(requests.length)throw Error('Training triggered network: '+requests.join('; '));
  console.log('PASS: role/account training reset, courier practice, scoped case completion, and no real network');
}finally{await browser.close();}
