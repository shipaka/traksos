// Read-only contextual assistant for every dashboard. No AI claims; precise help by role and route.
import { useMe } from '../ui.tsx';
import { trainingRole } from './training.tsx';
import { RoadsideSafetyPanel } from './roadsideSafetyPanel.tsx';
import { showRoadsideSafety, roadsideSafetyPlacement } from './roadsideSafety.ts';
const contexts: Record<string, [string,string]> = {
  '': ['Рабочий стол', 'Здесь ближайшие действия. История, деньги и документы находятся в Меню. Для срочной помощи используйте SOS.'],
  sos: ['Помощь в дороге', 'Выберите мастера, эвакуатор или СТО, затем укажите машину, место и проблему. До подтверждения проверьте полный расчёт.'],
  new: ['Создание заявки', 'Заполните транспорт, местоположение и проблему. Цена, комиссия и условия отмены должны быть понятны до заказа.'],
  order: ['Заявка', 'Смотрите статусы и подтверждайте только согласованные работы. Если потребуется новая услуга, это отдельная заявка после вашего согласия.'],
  orders: ['Заявки и история', 'Активные заказы требуют внимания. Завершённые остаются в истории. Спор и связь с поддержкой — из карточки.'],
  garage: ['Мой транспорт', 'Добавьте марку, модель, год. VIN необязателен, но помогает подобрать запчасти и связать историю ремонтов.'],
  fleet: ['Мой автопарк', 'Здесь водительские доступы, QR, лимиты заказов и согласования расходов.'],
  work: ['Кабинет исполнителя', 'Проверяйте доступность и заявки. Последовательность: принять → выехал → на месте → работа → расчёт и завершение. Кнопка «Фото» прикрепляет изображение к текущей заявке; его видят только участники. Расходы согласовывайте отдельно.'],
  base: ['Кабинет СТО', 'Новые заявки → машины в ремонте → готовые → счета. На новую смету требуется согласие клиента.'],
  insurance: ['Страхование', 'Проверяйте назначенные запросы, условия и документы. Предложение не означает выпущенный полис.'],
  inspections: ['Техосмотры', 'Здесь только назначенные заявки на техосмотр. Учёт выполнения не означает выдачу диагностической карты.'],
  admin: ['Администратор', 'Контроль заявок и исполнителей, тарифы, оферты, обращения и тестирование ролей. Обновление сервера — отдельно.'],
  moderation: ['Модератор', 'Проверяйте жалобы и подтверждения от обеих сторон. Любое решение должно иметь понятное основание.'],
  menu: ['Меню и разделы', 'В Android откройте нижнее «Меню»: рабочие разделы, профиль, обучение и документы сгруппированы отдельно. Возврат на рабочий стол доступен здесь и в нижней панели.'],
  profile: ['Профиль и настройки', 'Здесь данные аккаунта, документы, пароль и связанные разрешения. Не публикуйте конфиденциальные данные в чате.'],
  shop: ['Запчасти', 'Поиск по артикулу, названию и автомобилю. Сроки и наличие требуется проверить; не считайте карточку подтверждённым заказом.'],
  support: ['Поддержка', 'Опишите номер заявки, проблему и нужный результат. Не отправляйте пароли и коды подтверждения.'],
};
export function ContextHelp({ page }: {page:string}) {
  const { me, mode } = useMe();
  if (!me || ['help','training','practice','offer','rules'].includes(page)) return null;
  const role = trainingRole(mode, me.roles, me.owner_id);
  const [title, description] = contexts[page] ?? contexts[''];
  // The offer audience is the actual role, not a generic client fallback.
  const offerAudience:Record<string,string>={
    owner:'client',driver:'client',client:'client',
    master:'performer',tow:'performer',consultant:'performer',service:'performer',
    insurer:'insurer',inspection:'inspection',
  };
  const roleHelp=offerAudience[role]??null;
  return <details className="tr-context-help">
    <summary aria-label={'Подсказка: ' + title}>? Что здесь делать?</summary>
    <div className="tr-context-help-content"><strong>{title}</strong><p>{description}</p>
      <div className="row"><a href={'#/training/' + role}>Обучение</a><a href={'#/practice/' + role}>Практика</a>
        {roleHelp&&<a href={'#/offer/' + roleHelp}>Условия</a>}</div>
      {showRoadsideSafety(role, page) && roadsideSafetyPlacement(page, false) === 'context' && <RoadsideSafetyPanel />}
    </div>
  </details>;
}
