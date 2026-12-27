import {TrakBotGuideMascot} from '../trakbotGuideMascot.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMe } from '../ui.tsx';
import { advanceFirstRoleTour, firstRoleTourEvent, markFirstRoleTourTopic, readyForNextFirstRoleTour, isFirstRoleTourCustomer, readFirstRoleTour, setFirstRoleTourMenu } from './firstRoleTour.ts';
import { trainingRole } from './training.tsx';

type TourStep = { selector: string; title: string; description: string };
function tourSteps(mode: string, role: string): TourStep[] {
  const start: TourStep[] = [
    { selector: 'header.top', title: 'Это ваш TrakSOS', description: 'Здесь вход в основные разделы и уведомления. Все элементы управления настоящие; экскурсия их не нажимает.' },
  ];
  const byRole: Record<string, TourStep> = {
    owner: { selector: '.desktop-quick-links, main a[href="#/sos"]', title: 'Начните с нужной услуги', description: 'Выездной мастер, эвакуатор, СТО или консультация. В срочной ситуации откройте SOS.' },
    driver: { selector: '.desktop-quick-links, main a[href="#/sos"]', title: 'Помощь для вашей машины', description: 'Выберите проблему или SOS. Если сумма выше лимита, её подтверждает владелец.' },
    master: { selector: '.work-command-hero, main a[href="#/work"]', title: 'Управляйте рабочей линией', description: 'Здесь статус доступности, активные заявки и рабочая информация. Без выхода на линию новые заявки могут не поступать.' },
    tow: { selector: '.work-command-hero, main a[href="#/work"]', title: 'Ваши эвакуации', description: 'Сверьте возможность перевозки, стоимость и маршрут до принятия новой заявки.' },
    courier: { selector: 'main[aria-label="Рабочий кабинет курьера TrakSOS"] h1', title: 'Мои доставки', description: 'На рабочем столе откройте назначенную доставку, проверьте адрес и статус. Экскурсия не принимает рейс и не меняет статус.' },
    service: { selector: '.base-command-hero', title: 'Рабочий стол СТО', description: 'Здесь новые обращения, машины в ремонте и финансы. Каждая смета согласуется с клиентом.' },
    insurer: { selector: '.partner-workspaces', title: 'Страхование по разделам', description: 'Запросы, техосмотры, финансы и настройки отделены друг от друга.' },
    inspection: { selector: '.partner-workspaces', title: 'Технические осмотры', description: 'Здесь учёт назначенных запросов. Отметка статуса — не выдача диагностической карты.' },
    moderator: { selector: 'main', title: 'Очередь решений', description: 'Открывайте карточку, проверяйте факты обеих сторон, сохраняйте основание решения и способ оспорить.' },
    admin: { selector: 'main', title: 'Панель управления', description: 'Заявки, проверка партнёров, деньги, оферты и тестовый центр. Реальные изменения требуют подтверждения.' },
  };
  if (byRole[role]) start.push(byRole[role]);
  const menuSelector = window.matchMedia('(max-width:899px)').matches
    ? '.tabbar a[href="#/menu"]' : '.account-menu > summary';
  start.push(
    { selector: menuSelector, title: 'Все функции — в Меню', description: 'На телефоне нижняя кнопка «Меню» открывает рабочие разделы, документы, обучение, настройки и выход. На ПК то же находится в верхнем меню.' },
    { selector: '.tr-context-help > summary', title: 'Подсказка именно для этого экрана', description: '«Что здесь делать?» объясняет ближайший шаг и показывает ссылки на обучение и условия.' },
  );
  return start;
}
function rectOf(selector: string) {
  const el = [...document.querySelectorAll<HTMLElement>(selector)].find(node=>{const b=node.getBoundingClientRect();return b.width>0&&b.height>0&&b.right>0&&b.bottom>0&&b.left<innerWidth&&b.top<innerHeight;});
  const r = el?.getBoundingClientRect();
  if (!r || r.width <= 0 || r.height <= 0 || r.right <= 0 ||
      r.left >= window.innerWidth || r.bottom <= 0 || r.top >= window.innerHeight)
    return null;
  // Clamp BOTH ends of each axis: the previous code could draw a spotlight
  // wider than the viewport when a target was only partly visible on the right.
  const x=Math.max(4,r.left-5),y=Math.max(4,r.top-5);
  const right=Math.min(window.innerWidth-4,r.right+5);
  const bottom=Math.min(window.innerHeight-4,r.bottom+5);
  if(right<=x||bottom<=y)return null;
  return {x,y,width:right-x,height:bottom-y};
}
export function requestRoleTour(trigger:HTMLElement) {
  const menuToggle=trigger.closest('details.account-menu')?.querySelector<HTMLElement>(':scope > summary');
  window.dispatchEvent(new CustomEvent('traksos-tour-start',{detail:{origin:menuToggle??trigger}}));
}
export function RoleTour({ page }: { page:string }) {
  const { me, mode } = useMe();
  const role = trainingRole(mode,me?.roles ?? [],me?.owner_id);
  const [open,setOpen] = useState(false);
  const [i,setI] = useState(0);
  const [rect,setRect] = useState<ReturnType<typeof rectOf>>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const bubbleRef=useRef<HTMLElement>(null);
  const origin=useRef<HTMLElement|null>(null);
  const [viewport,setViewport]=useState(()=>({width:window.innerWidth,height:window.innerHeight}));
  const identity=(me?.id??'guest')+':'+mode+':'+role;
  const activeScope=useRef({identity,page});
  activeScope.current={identity,page};
  const close=()=>{
    setOpen(false);
    const scope=activeScope.current,target=origin.current;
    requestAnimationFrame(()=>{
      if(activeScope.current.identity!==scope.identity||activeScope.current.page!==scope.page)return;
      const visible=(el:HTMLElement|null):el is HTMLElement=>!!el?.isConnected&&el!==document.body&&
        !!el.getClientRects().length&&getComputedStyle(el).visibility==='visible'&&!el.closest('[inert]');
      const focus=(el:HTMLElement|null)=>{
        if(!visible(el))return false;
        if(!el.matches('a,button,input,summary,[tabindex]'))el.tabIndex=-1;
        el.focus();
        return document.activeElement===el;
      };
      if(focus(target))return;
      const fallback=[...document.querySelectorAll<HTMLElement>('main h1'),
        ...document.querySelectorAll<HTMLElement>('header.top .account-menu > summary, header.top a, header.top button')];
      fallback.some(focus);
    });
  };
  const previousIdentity=useRef(identity);
  const steps = useMemo(()=>tourSteps(mode,role),[mode,role]);
  const safeIndex=Math.max(0,Math.min(i,steps.length-1));
  // A mode/account change can happen while the modal is open. Never let a
  // previous user's role-specific tour persist in the next private cabinet.
  useEffect(()=>{
    if(previousIdentity.current!==identity){
      previousIdentity.current=identity;
      setOpen(false);setI(0);setRect(null);
    }
  },[identity]);
  useEffect(()=>{
    const start=(event:Event)=>{
      if(!me)return;
      const candidate=event instanceof CustomEvent?event.detail?.origin:document.activeElement;
      origin.current=candidate instanceof HTMLElement?candidate:null;
      setI(0);setRect(null);setOpen(true);
    };
    window.addEventListener('traksos-tour-start',start);
    return()=>window.removeEventListener('traksos-tour-start',start);
  },[me?.id]);
  useEffect(()=>{
    if(!me || (page!==''&&page!=='login'))return;
    try {
      if(sessionStorage.getItem('traksos.tour.pending')==='1'){
        // Do not consume the pending tour while still on the public login:
        // it must open for the actual authenticated account.
        sessionStorage.removeItem('traksos.tour.pending');
        origin.current=null;setI(0);setOpen(true);
      }
    }catch{/* restricted storage */}
  },[page,me?.id]);
  useEffect(()=>{
    if(!open)return;
    const update=()=>{setRect(rectOf(steps[safeIndex].selector));setViewport({width:window.innerWidth,height:window.innerHeight});};
    const target=[...document.querySelectorAll<HTMLElement>(steps[safeIndex].selector)].find(node=>node.getClientRects().length);
    if(target&&!rectOf(steps[safeIndex].selector))target.scrollIntoView({block:'center',inline:'nearest'});
    update();
    window.addEventListener('resize',update);window.addEventListener('scroll',update,true);
    nextButton.current?.focus();
    return()=>{window.removeEventListener('resize',update);window.removeEventListener('scroll',update,true);};
  },[open,safeIndex,steps]);
  // Trap Tab inside the modal and handle Escape even when focus is outside
  // the tour bubble. This prevents keyboard focus escaping into private
  // buttons behind the overlay.
  useEffect(()=>{
    if(!open||!me)return;
    const onKey=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.preventDefault();close();return;}
      if(e.key!=='Tab')return;
      const controls=Array.from(bubbleRef.current?.querySelectorAll<HTMLButtonElement>(
        'button:not(:disabled)')??[]);
      if(!controls.length)return;
      const first=controls[0],last=controls[controls.length-1];
      if(e.shiftKey && (document.activeElement===first ||
          !bubbleRef.current?.contains(document.activeElement))){
        e.preventDefault();last.focus();
      }else if(!e.shiftKey && (document.activeElement===last ||
          !bubbleRef.current?.contains(document.activeElement))){
        e.preventDefault();first.focus();
      }
    };
    window.addEventListener('keydown',onKey,true);
    return()=>window.removeEventListener('keydown',onKey,true);
  },[open,me?.id]);
  const lastPage = useRef(page);
  useEffect(()=>{if(lastPage.current!==page&&open)setOpen(false);lastPage.current=page;},[page]); // close only on actual navigation
  if(!me||!open)return null;
  const step=steps[safeIndex];
  const box=rect;
  const width=Math.min(360,Math.max(0,viewport.width-24));
  const left=box?Math.max(12,Math.min(viewport.width-width-12,box.x)):12;
  const idealTop=box?box.y+box.height+12:12;
  const top=Math.max(12,Math.min(idealTop,viewport.height-260));
  return <div className="tr-tour" role="dialog" aria-modal="true" aria-label="Короткая экскурсия по кабинету"
    onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();close();}}}>
    <div className="tr-tour-cover" />
    {box&&<div className="tr-tour-spot" aria-hidden="true" style={{left:box.x,top:box.y,width:box.width,height:box.height}} />}
    <section ref={bubbleRef} className="tr-tour-bubble" style={{left,top,width,maxHeight:Math.max(0,viewport.height-top-12)}}>
      <span className="label">TrakBot · шаг {safeIndex+1} из {steps.length}</span>
      <div className="tr-tour-copy"><h2>{step.title}</h2><p>{step.description}</p>{!box&&<p className="note">Элемент не виден на этом экране. Можно перейти к следующему шагу.</p>}</div>
      <div className="tr-tour-actions">
        <button type="button" className="btn ghost" onClick={close}>Закрыть</button>
        <div className="row">
          <button className="btn ghost" type="button" disabled={safeIndex===0} onClick={()=>setI(k=>Math.max(0,k-1))}>Назад</button>
          <button ref={nextButton} className="btn" type="button" onClick={()=>safeIndex===steps.length-1?close():setI(k=>k+1)}>
            {safeIndex===steps.length-1?'Готово':'Дальше'}
          </button>
        </div>
      </div>
    </section>
  </div>;
}

function useFirstRoleTourState(id?: string) {
  const [,refresh]=useState(0);
  useEffect(()=>{
    const update=()=>refresh(n=>n+1);
    window.addEventListener(firstRoleTourEvent,update);
    window.addEventListener('storage',update);
    return()=>{
      window.removeEventListener(firstRoleTourEvent,update);
      window.removeEventListener('storage',update);
    };
  },[]);
  return readFirstRoleTour(id);
}

export function useRoleTourPending(id?: string) {
  const state=useFirstRoleTourState(id);
  return !!state&&!state.completed;
}

export function useRoleTourMenuVisible(id?: string) {
  return useFirstRoleTourState(id)?.showMenu!==false;
}

export function FirstRoleTourSettings() {
  const {me}=useMe();
  const state=useFirstRoleTourState(me?.id);
  if(!me||!state?.completed)return null;
  return <>
    <label className="row">
      <input type="checkbox" checked={state.showMenu} onChange={event=>setFirstRoleTourMenu(me.id,event.currentTarget.checked)} />
      <span>Показывать обзор кнопок в меню</span>
    </label>
    <p className="note">Первый обзор пройден. Его можно повторить вручную даже после отключения кнопки в меню.</p>
    <button type="button" className="btn ghost" onClick={event=>requestRoleTour(event.currentTarget)}>Повторить обзор кнопок</button>
  </>;
}

// Three controls in each of four quick screens. These are safe practice buttons, not actions.
const firstCustomerSteps=[
  {title:'Куда смотреть каждый день',pose:'arrive',buttons:[
    ['Рабочее меню','На ПК слева основные разделы: заявки, помощь, запчасти и транспорт. На телефоне начните с нижней панели и вкладки «Меню».'],
    ['Аккаунт и настройки','На ПК меню аккаунта справа сверху, на телефоне — «Профиль». Проверьте контакты и настройки один раз; ежедневно туда заходить не нужно.'],
    ['Мой транспорт','Владелец добавляет технику в гараж. Водитель автопарка подтверждает назначенную машину по приглашению или QR-коду. Марка, модель и год помогают искать нужные детали и быстрее заполнять заявку.'],
  ]},
  {title:'Заявки и помощь на дороге',pose:'point-right',buttons:[
    ['SOS','Когда ждать нельзя, откройте «Помощь в дороге». Проверьте точку и описание до отправки заявки.'],
    ['Выездной мастер','Опишите проблему и выберите «Сейчас» для срочного выезда. Запись на время ещё недоступна; для будущего выезда можно сохранить черновик.'],
    ['Эвакуатор','В «Помощи в дороге» выберите эвакуатор. Проверьте точку забора, место доставки и особенности машины.'],
    ['Заявки','Здесь активные заявки, их статусы и история. Откройте нужную карточку, чтобы сверить детали.'],
  ]},
  {title:'Запчасти и техническая информация',pose:'point-left',buttons:[
    ['Магазин запчастей','Слева на ПК или через «Запчасти» на телефоне. Ищите по названию или артикулу; похожий номер не гарантирует совместимость.'],
    ['ТехБаза','Выберите марку, модель и систему, чтобы найти нужный код, узел или схему.'],
    ['TrakBot','Нажмите «Давай найдём» в магазине: ТракБот проверит справочник. VIN и телефон для подбора не нужны.'],
  ]},
  {title:'Обучение, деньги и поддержка',pose:'smile',buttons:[
    ['Обучение','В «Помощь и обучение» есть «Обучение по шагам», тренажёр и подсказки. К материалам можно вернуться в любой момент.'],
    ['Финансы','Клиент проверяет оплату в карточке заявки, покупки — в истории магазина. У исполнителей свой раздел «Финансы и выплаты».'],
    ['Поддержка','В «Помощи и обучении» откройте «Поддержка», если нужна помощь с сайтом, заказом или спорной ситуацией. Для срочной помощи на дороге используйте SOS.'],
    ['Повтор обзора','После завершения можно повторить обзор или убрать кнопку обзора в настройках профиля.'],
  ]},
] as const;

export function FirstRoleTour() {
  const {me,mode}=useMe();
  const state=useFirstRoleTourState(me?.id);
  const titleRef=useRef<HTMLHeadingElement>(null);
  const next=useRef(false);
  const [picked,setPicked]=useState<{step:number;item:number}|null>(null);
  useEffect(()=>{
    if(!next.current)return;
    next.current=false;
    titleRef.current?.focus();
  },[state?.step,state?.completed]);
  if(!me || mode!=='client' || !isFirstRoleTourCustomer(me.roles) || !state || state.completed)return null;
  const step=firstCustomerSteps[state.step];
  if(!step)return null;
  const last=state.step===firstCustomerSteps.length-1;
  const canAdvance=readyForNextFirstRoleTour(state);
  const move=(direction:'back'|'next',control?:HTMLButtonElement)=>{
    const finishedAt=location.hash;
    const ownedFocus=document.activeElement===control;
    if(direction==='next'&&!canAdvance)return;
    next.current=!(last&&direction==='next');
    advanceFirstRoleTour(me.id,state.step,direction);
    if(last&&direction==='next'&&ownedFocus)requestAnimationFrame(()=>{
      if(location.hash!==finishedAt)return;
      const heading=document.querySelector<HTMLElement>('main h1');
      if(heading&&document.activeElement===document.body){heading.tabIndex=-1;heading.focus();}
    });
  };
  const active=picked?.step===state.step?picked.item:null;
  return <section className="card stack trakbot-onboarding" aria-labelledby="tr-first-role-tour-title">
    <div className="row">
      <TrakBotGuideMascot pose={step.pose} size="large"/>
      <div>
        <span className="label">TrakBot · первый обзор · шаг {state.step+1} из {firstCustomerSteps.length}</span>
        <h2 id="tr-first-role-tour-title" ref={titleRef} tabIndex={-1}>{step.title}</h2>
      </div>
    </div>
    <p className="note">Откройте каждую учебную кнопку этого шага. Заявки и настройки не изменятся.</p>
    {state.step===0&&<p className="note">Если вы открыли QR-наклейку машины автопарка, завершите обзор и нажмите «Я водитель этой машины» на карточке. Если ушли с карточки, отсканируйте наклейку снова. Сам обзор не привязывает машину.</p>}
    <div className="trakbot-onboarding-steps" role="group" aria-label="Учебные кнопки">
      {step.buttons.map(([label],item)=><button type="button" className="btn ghost small" key={label} aria-pressed={active===item}
        onClick={()=>{markFirstRoleTourTopic(me.id,state.step,item);setPicked({step:state.step,item});}}>{label}{((state.visited??0)&(1<<item))!==0&&<span aria-label="Просмотрено"> ✓</span>}</button>)}
    </div>
    <p className="trakbot-onboarding-hint" aria-live="polite">
      {active===null?'Начните с любой кнопки на этом экране.':step.buttons[active]?.[1]}
    </p>
    <div className="row">
      <button className="btn ghost" type="button" disabled={state.step===0} onClick={()=>move('back')}>Назад</button>
      <button className="btn" type="button" disabled={!canAdvance} onClick={e=>move('next',e.currentTarget)}>{last?'Завершить обзор':'Дальше'}</button>
      <a className="btn ghost" href="#/sos">Нужна срочная помощь</a>
    </div>
  </section>;
}
