import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { api } from '../api.ts';
import { publicOperatorContacts } from '../publicOperatorContacts.ts';

/** Read-only public pages; legal documents are served from the active server version. */
export function GuestCompany() {
  return <main className="guest-info-page">
    <div className="guest-info-top"><a href="#/">← Главная</a><span>О КОМПАНИИ</span></div>
    <section className="guest-info-hero">
      <span className="guest-info-overline">TRAKSOS · ГРУЗОВОЙ ТРАНСПОРТ</span>
      <h1>Компания TrakSOS</h1>
      <p>TrakSOS объединяет сервисы, связанные с грузовыми автомобилями и прицепами: помощь в дороге, ремонт, подбор запчастей и оформление страховых обращений.</p>
      <p>На этапе запуска выездные услуги ориентированы на Санкт-Петербург и Ленинградскую область. Доступность конкретных специалистов и сервисов определяется при оформлении заявки.</p>
      <div className="guest-info-actions">
        <a href="#/register">Зарегистрироваться</a><a href="#/join">Стать партнёром</a>
      </div>
    </section>
    <section className="guest-info-section guest-info-company-note" aria-labelledby="guest-app-info-title">
      <h2 id="guest-app-info-title">Приложение TrakSOS</h2>
      <p>Заявки, специалисты, документы и связь с мастером — в одном приложении.</p>
      <p>Скоро в RuStore. Ссылка на скачивание появится после публикации приложения.</p>
      <p>До публикации вы можете пользоваться доступными сервисами через сайт.</p>
    </section>
    <section className="guest-info-section guest-info-company-note">
      <h2>О платформе</h2>
      <p>TrakSOS помогает владельцам грузового транспорта, водителям и профессиональным исполнителям взаимодействовать в единой системе. Для просмотра условий заказа, комиссий и работы сервисов необходим вход в личный кабинет.</p>
      <p>Официальные реквизиты оператора платформы будут опубликованы здесь после окончательного согласования. Непроверенные данные не размещаем.</p>
    </section>
  </main>;
}

export function GuestNotFound() {
  const title=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{title.current?.focus();},[]);
  return <main className="guest-info-page guest-not-found">
    <section className="guest-info-hero" aria-labelledby="guest-not-found-title">
      <span className="guest-info-overline">TRAKSOS · НАВИГАЦИЯ</span>
      <h1 id="guest-not-found-title" ref={title} tabIndex={-1}>Страница не найдена</h1>
      <p>Проверьте ссылку или вернитесь на главную.</p>
      <div className="guest-info-actions"><a href="#/">На главную</a></div>
    </section>
  </main>;
}

const guestOfferReturnKey='traksosGuestOfferReturn';
function rememberGuestOffer(event:MouseEvent<HTMLAnchorElement>){
  if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  // Save on the catalogue history entry, not on the document or in storage.
  const link=event.currentTarget.getAttribute('href');
  try{history.replaceState({...history.state,[guestOfferReturnKey]:link},'');}catch{/* navigation remains available */}
}
export function GuestOffers() {
  const links=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(document.activeElement!==document.body)return;
    const source=history.state?.[guestOfferReturnKey];
    if(typeof source!=='string'||!links.current)return;
    const link=Array.from(links.current.querySelectorAll<HTMLAnchorElement>('a[href]'))
      .find(a=>a.getAttribute('href')===source);
    if(!link)return;
    const frame=requestAnimationFrame(()=>{
      if(document.activeElement!==document.body||!link.isConnected)return;
      link.focus({preventScroll:true});
      const box=link.getBoundingClientRect();
      if(box.top<0||box.bottom>window.innerHeight)link.scrollIntoView({block:'center',behavior:'instant'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);
  return <main className="guest-info-page guest-info-offers">
    <div className="guest-info-top"><a href="#/">← Главная</a><span>ЮРИДИЧЕСКАЯ ИНФОРМАЦИЯ</span></div>
    <section className="guest-info-hero">
      <span className="guest-info-overline">TRAKSOS · ДОКУМЕНТЫ</span>
      <h1>Оферты и документы</h1>
      <p>Ознакомьтесь с действующими редакциями документов до регистрации. Тексты оферт и их даты загружаются с сервера TrakSOS.</p>
      <div className="guest-info-grid" ref={links}>
        <a onClick={rememberGuestOffer} href="#/offer/client"><b>Оферта для клиентов</b><small>Пользование сервисом</small></a>
        <a onClick={rememberGuestOffer} href="#/offer/performer"><b>Условия для партнёров</b><small>Работа через TrakSOS</small></a>
        <a onClick={rememberGuestOffer} href="#/offer/privacy"><b>Обработка персональных данных</b><small>Политика конфиденциальности</small></a>
        <a onClick={rememberGuestOffer} href="#/offer/insurer"><b>Договор страхового партнёра</b><small>Страховые услуги</small></a>
        <a onClick={rememberGuestOffer} href="#/offer/inspection"><b>Договор оператора техосмотра</b><small>Технический осмотр</small></a>
        <a onClick={rememberGuestOffer} href="#/rules"><b>Правила площадки</b><small>Порядок работы сервиса</small></a>
      </div>
    </section>
    <p className="guest-info-note">Если документ ещё не опубликован, страница документа сообщит об этом. Отсутствующие юридические тексты не подменяются примерными.</p>
  </main>;
}


/** Guest assistance uses only the existing public operator contacts.
 * Never expose private support tickets or invent an unconfigured contact. */
export function GuestAuthSupport() {
  const [open,setOpen]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const retryFocus=useRef(false), statusRef=useRef<HTMLSpanElement>(null);
  const [result,setResult]=useState<{status:'loading'|'ready'|'error';phone?:string;email?:string}>({status:'loading'});
  useEffect(()=>{
    // A later focus move cancels the retry's pending focus handoff, even
    // if that other control has lost focus again by the time the GET settles.
    const cancel=()=>{retryFocus.current=false;};
    document.addEventListener('focusin',cancel);
    return ()=>document.removeEventListener('focusin',cancel);
  },[]);
  useEffect(()=>{
    if(open&&retryFocus.current&&result.status!=='loading'){
      retryFocus.current=false;
      if(document.activeElement===document.body)statusRef.current?.focus();
    }
  },[open,result.status]);
  useEffect(()=>{
    if(!open){retryFocus.current=false;return;}
    const controller=new AbortController();
    setResult({status:'loading'});
    void api<{phone?:unknown;email?:unknown}>('GET','/api/legal',undefined,{signal:controller.signal})
      .then(data=>{
        if(controller.signal.aborted)return;
        setResult({status:'ready',
          phone:typeof data?.phone==='string'?data.phone.trim():undefined,
          email:typeof data?.email==='string'?data.email.trim():undefined});
      }).catch(()=>{if(!controller.signal.aborted)setResult({status:'error'});});
    return ()=>controller.abort();
  },[open,attempt]);
  const {dial,mail,invalid}=publicOperatorContacts(result);
  const retry=(event:MouseEvent<HTMLButtonElement>)=>{
    retryFocus.current=document.activeElement===event.currentTarget;
    setAttempt(n=>n+1);
  };
  const retryButton=<button type="button" className="btn ghost" onClick={retry}>Повторить загрузку контактов</button>;
  return <details className="guest-auth-support" open={open}
    onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary className="note">Не удаётся войти?</summary>
    <div className="stack note" style={{overflowWrap:'anywhere',marginTop:8}}>
      <span>Для обращений по заявкам нужен вход в личный кабинет. Если забыли пароль, воспользуйтесь восстановлением по SMS.</span>
      <span>Если восстановить доступ не получается, используйте опубликованные контакты площадки. Не сообщайте пароль или SMS-код.</span>
      {result.status==='loading'?<span role="status">Загружаем контакты…</span>:
        result.status==='error'?<>
          <span ref={statusRef} tabIndex={-1} role="status">Не удалось загрузить контакты.</span>
          {retryButton}
        </>:<>
          <span ref={statusRef} tabIndex={-1} role="status">{dial||mail?'Контакты поддержки загружены.':invalid?'Опубликованные контакты поддержки пока недоступны.':'Контакты поддержки пока не опубликованы.'}</span>
          {dial&&<span>Телефон: <a href={dial.href}>{dial.label}</a></span>}
          {mail&&<span>Почта: <a href={mail.href}>{mail.label}</a></span>}
          {invalid&&<>{(dial||mail)&&<span>Один из контактов пока недоступен.</span>}{retryButton}</>}
        </>}
    </div>
  </details>;
}
