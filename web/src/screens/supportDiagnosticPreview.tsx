import {supportDiagnosticPayload, type SupportDiagnosticDraft} from './supportDiagnosticDraft.ts';

const screenLabels: Record<SupportDiagnosticDraft['screen'],string> = {
  client_home:'Главная клиента',orders:'Заявки',order_detail:'Карточка заявки',
  garage:'Гараж',fleet:'Автопарк',master_workspace:'Кабинет мастера',
  service_workspace:'Кабинет СТО',tow_workspace:'Кабинет эвакуатора',
  insurance:'Страхование',parts:'Запчасти',finance:'Финансы',support:'Поддержка',
  admin_workspace:'Админка',moderation:'Модерация',other:'Другой экран',
};
const categoryLabels: Record<SupportDiagnosticDraft['category'],string> = {
  navigation:'Переход между экранами',network:'Связь',timeout:'Время ожидания',
  server_error:'Ошибка сервера',display:'Отображение',other:'Другая проблема',
};
type Props = {
  draft:SupportDiagnosticDraft|null;
  approved:SupportDiagnosticDraft|null;
  onApprovalChange:(approved:SupportDiagnosticDraft|null)=>void;
  disabled?:boolean;
};
// Controlled opt-in only. The existing ticket form owns submission, ticket/session
// lifetime and retry. No automatic capture, network request or local storage.
export function SupportDiagnosticPreview({draft,approved,onApprovalChange,disabled=false}:Props) {
  const safe = draft && supportDiagnosticPayload(draft,draft);
  if (!draft || !safe || !safe.consent) return <p>Технические сведения недоступны. Обращение можно отправить без них.</p>;
  const checked = supportDiagnosticPayload(draft,approved).consent;
  return <fieldset disabled={disabled}>
    <legend>Технические сведения (необязательно)</legend>
    <p>Проверьте данные перед отправкой. Они помогут разобраться с проблемой, но не подтверждают причину сбоя.</p>
    <SupportDiagnosticDetails draft={safe}/>
    <p>Адрес страницы, пароль, телефон, платёжные данные и скриншоты не включаются в это приложение к обращению.</p>
    <label><input type="checkbox" checked={checked}
      onChange={event=>onApprovalChange(event.currentTarget.checked?draft:null)}/> Приложить указанные технические сведения</label>
  </fieldset>;
}

/** Read-only display of a validated coarse snapshot. */
export function SupportDiagnosticDetails({draft:safe}:{draft:SupportDiagnosticDraft}) {
  return <dl>
      <dt>Экран</dt><dd>{screenLabels[safe.screen]}</dd>
      <dt>Платформа</dt><dd>{safe.platform==='web'?'Веб':'Android'}</dd>
      <dt>Версия сборки</dt><dd style={{overflowWrap:'anywhere'}}>{safe.buildSha}</dd>
      <dt>Время (UTC)</dt><dd>{safe.capturedAt}</dd>
      <dt>Тип проблемы</dt><dd>{categoryLabels[safe.category]}</dd>
      {safe.requestId && <><dt>Идентификатор запроса</dt><dd style={{overflowWrap:'anywhere'}}>{safe.requestId}</dd></>}
    </dl>;
}
