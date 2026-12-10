import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';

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

export function GuestOffers() {
  return <main className="guest-info-page guest-info-offers">
    <div className="guest-info-top"><a href="#/">← Главная</a><span>ЮРИДИЧЕСКАЯ ИНФОРМАЦИЯ</span></div>
    <section className="guest-info-hero">
      <span className="guest-info-overline">TRAKSOS · ДОКУМЕНТЫ</span>
      <h1>Оферты и документы</h1>
      <p>Ознакомьтесь с действующими редакциями документов до регистрации. Тексты оферт и их даты загружаются с сервера TrakSOS.</p>
      <div className="guest-info-grid">
        <a href="#/offer/client"><b>Оферта для клиентов</b><small>Пользование сервисом</small></a>
        <a href="#/offer/performer"><b>Условия для партнёров</b><small>Работа через TrakSOS</small></a>
        <a href="#/offer/insurer"><b>Договор страхового партнёра</b><small>Условия страхового партнёра</small></a>
        <a href="#/offer/inspection"><b>Договор оператора техосмотра</b><small>Условия оператора техосмотра</small></a>
        <a href="#/offer/privacy"><b>Обработка персональных данных</b><small>Политика конфиденциальности</small></a>
        <a href="#/rules"><b>Правила площадки</b><small>Порядок работы сервиса</small></a>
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
  const retryFocus=useRef(false),contacts=useRef<HTMLDivElement>(null);
  const [result,setResult]=useState<{status:'loading'|'ready'|'error';phone?:string;email?:string}>({status:'loading'});
  useEffect(()=>{
    if(!open)return;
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
  useEffect(()=>{if(!open){retryFocus.current=false;return;}if(retryFocus.current&&result.status!=='loading'){retryFocus.current=false;(contacts.current?.querySelector<HTMLElement>('a[href],button')??contacts.current)?.focus();}},[open,result.status]);
  const dial=result.phone?.replace(/[\s()-]/g,'');
  const validPhone=!!dial&&/^\+?[0-9]{5,15}$/.test(dial);
  const validEmail=!!result.email&&/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(result.email);
  return <details className="guest-auth-support" open={open}
    onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary className="note">Не удаётся войти?</summary>
    <div ref={contacts} tabIndex={-1} className="stack note" style={{overflowWrap:'anywhere',marginTop:8}}>
      <span>Для обращений по заявкам нужен вход в личный кабинет. Если забыли пароль, воспользуйтесь восстановлением по SMS.</span>
      <span>Если восстановить доступ не получается, используйте опубликованные контакты площадки. Не сообщайте пароль или SMS-код.</span>
      {result.status==='loading'?<span role="status">Загружаем контакты…</span>:
        result.status==='error'?<>
          <span role="status">Не удалось загрузить контакты.</span>
          <button type="button" className="btn ghost" onClick={()=>{retryFocus.current=true;setResult({status:'loading'});setAttempt(n=>n+1);}}>Повторить загрузку контактов</button>
        </>:<>
          {result.phone&&<span>Телефон: {validPhone?<a href={'tel:'+dial}>{result.phone}</a>:result.phone}</span>}
          {result.email&&<span>Почта: {validEmail?<a href={'mailto:'+result.email}>{result.email}</a>:result.email}</span>}
          {!result.phone&&!result.email&&<span role="status">Контакты поддержки пока не опубликованы.</span>}
        </>}
    </div>
  </details>;
}
