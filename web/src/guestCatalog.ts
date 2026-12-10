// Single source of public service catalogue for desktop, mobile and Android WebView.
// Showcase items describe capabilities, not current supply or guaranteed availability.
export const SERVICE_TILES = [
  { id: 'tow', icon: '↗', title: 'Эвакуация', hint: 'Доставка грузового автомобиля в сервис' },
  { id: 'van', icon: '⚒', title: 'Выездной мастер', hint: 'Диагностика и ремонт на месте' },
  { id: 'sto', icon: '▤', title: 'СТО и сервисы', hint: 'Ремонт, ТО, диагностика, шиномонтаж' },
  { id: 'insurance', icon: '◇', title: 'Страхование', hint: 'ОСАГО, КАСКО, грузы и ответственность' },
  { id: 'parts', icon: '⚙', title: 'Запчасти', hint: 'Доступность каталога после входа' },
  { id: 'consult', icon: '☏', title: 'Консультации', hint: 'Техническая помощь по телефону' },
] as const;
// Owner-approved PUBLIC six tiles of 19 Nov 2026. Keep SERVICE_TILES
// as the underlying technical catalogue: services not in this promotional
// row (master, tow, consultation) must continue to work elsewhere.
export const PUBLIC_HOME_TILES = [
  { id:'sos', icon:'⚠', title:'SOS', hint:'Экстренная помощь на дороге', href:'#/explore/sos' },
  { id:'air', icon:'◉', title:'Эфир', hint:'Общение и помощь водителей', href:'#/explore/air' },
  { id:'sto', icon:'⚒', title:'СТО', hint:'Проверенные сервисы и ремонт', href:'#/explore/sto' },
  { id:'ecu', icon:'▣', title:'ЭБУ', hint:'Диагностика и решения', href:'#/explore/ecu' },
  { id:'parts', icon:'⚙', title:'Запчасти', hint:'Доступность каталога после входа', href:'#/explore/parts' },
  { id:'insurance', icon:'◇', title:'Страхование', hint:'Подбор полиса для грузовика', href:'#/explore/insurance' },
] as const;

// Working secondary navigation. Not appearing in the six-tile banner must
// NEVER make an existing function disappear from the product.
export const PUBLIC_CAPABILITIES = [
  { title:'Помощь SOS', href:'#/explore/sos' },
  { title:'Выездной мастер', href:'#/explore/van' },
  { title:'Эвакуатор', href:'#/explore/tow' },
  { title:'СТО и ремонт', href:'#/explore/sto' },
  { title:'Ремонт ЭБУ', href:'#/explore/ecu' },
  { title:'Консультация', href:'#/explore/consult' },
  { title:'Эфир водителей', href:'#/explore/air' },
  { title:'ТехБаза и справочник', href:'#/explore/tech' },
  { title:'Мой гараж', href:'#/explore/garage' },
  { title:'Запчасти', href:'#/explore/parts' },
  { title:'Страхование', href:'#/explore/insurance' },
  { title:'Обучение', href:'#/explore/training' },
  { title:'TrakBot', href:'#/explore/trakbot' },
  { title:'Партнёрам', href:'#/join' },
] as const;

export type ServiceId = typeof SERVICE_TILES[number]['id'];
export type CatalogueItem = { label: string; key: string };
export const CATALOGUE: Record<ServiceId,{
  description: string; services: CatalogueItem[];
  client: string[]; provider: string[];
}> = {
  tow: {
    description: 'Заявка на эвакуацию грузовика, тягача или прицепа с указанием маршрута и техники.',
    services: [
      { label: 'Эвакуация грузовика', key:'truck' },
      { label: 'Эвакуация тягача с прицепом', key:'semi' },
      { label: 'Перевозка до СТО', key:'workshop' },
      { label: 'Эвакуация при ДТП', key:'accident' },
    ],
    client:['Оформление заявки','Выбор предложения','Статус и история обращений','Документы по заказу'],
    provider:['Заявки на эвакуацию','Маршруты и сведения о транспорте','Финансы и выплаты','История выполненных заказов'],
  },
  van: {
    description:'Специалист для диагностики или ремонта грузовика непосредственно на дороге.',
    services: [
      {label:'Автоэлектрика',key:'electric'}, {label:'Компьютерная диагностика',key:'diag'},
      {label:'Пневматика и тормоза',key:'air'}, {label:'Автономные отопители',key:'autonomy'},
      {label:'Выездной шиномонтаж',key:'tyre'}, {label:'Выездной ремонт гидравлики',key:'hydraulics'},
    ],
    client:['Оформление заявки','Выбор специализации мастера','Контроль этапов работы','История ремонтов'],
    provider:['Настройка специализаций','Приём заявок и статус линии','График выездов','Финансовый раздел'],
  },
  sto: {
    description:'Грузовые станции технического обслуживания и запись на ремонт.',
    services: [
      {label:'Запись в СТО',key:'booking'}, {label:'Ремонт грузовиков',key:'repair'}, {label:'Техническое обслуживание',key:'maintenance'},
      {label:'Компьютерная диагностика',key:'diagnostics'}, {label:'Ремонт прицепов',key:'trailer'},
      {label:'Шиномонтаж',key:'tyre'}, {label:'Ремонт гидравлики',key:'hydraulics'},
    ],
    client:['Поиск и запись в СТО','История обслуживания','Документы и счета','Запчасти для ремонта'],
    provider:['Календарь записей','Рабочие заявки и ремонты','Раздел финансов','Магазин запчастей'],
  },
  insurance: {
    description:'Страховые обращения по грузовому транспорту и перевозкам.',
    services: [
      {label:'ОСАГО',key:'osago'}, {label:'КАСКО',key:'kasko'},
      {label:'Страхование грузов',key:'cargo'}, {label:'Ответственность перевозчика',key:'liability'},
      {label:'Страхование транспорта юридических лиц',key:'business'},
    ],
    client:['Выбор страхового продукта','Оформление заявки','Предложения и переписка','Документы и история полисов'],
    provider:['Заявки клиентов','Расчёты и предложения','Документы и полисы','Рабочие финансы'],
  },
  parts: {
    description:'Доступность поиска и подбора запчастей проверяется после входа. История покупок доступна отдельно в кабинете.',
    services: [
      {label:'Поиск по артикулу / OEM',key:'oem'}, {label:'Подбор по грузовику',key:'vehicle'},
      {label:'Двигатель и трансмиссия',key:'engine'}, {label:'Электрика',key:'electric'},
      {label:'Тормоза и пневматика',key:'brakes'}, {label:'Ходовая часть',key:'suspension'},
      {label:'Прицепы и полуприцепы',key:'trailer'}, {label:'Оригиналы и аналоги',key:'analogs'},
    ],
    client:['Поиск и сравнение аналогов','Цена и наличие','Корзина и заказы','Повторная покупка'],
    provider:['Подбор деталей для ремонта','Поиск аналогов','Заказы в магазине','История закупок'],
  },
  consult: {
    description:'Технические консультации по проблемам грузового автомобиля и прицепа.',
    services: [
      {label:'Консультация по ошибкам и диагностике',key:'diag'},
      {label:'Помощь в выборе специалиста',key:'choice'},
    ],
    client:['Заявка на консультацию','Описание неисправности','Связь со специалистом','История рекомендаций'],
    provider:['Входящие консультации','История обращений','Финансовый раздел','Рабочий график'],
  },
};

export const TOP_CATALOGUE: { title: string; serviceIds: ServiceId[]; direct?: boolean }[] = [
  { title:'Помощь в дороге', serviceIds:['tow','van'] },
  { title:'Страхование', serviceIds:['insurance'] },
  { title:'Запчасти', serviceIds:['parts'], direct:true },
  { title:'СТО и сервисы', serviceIds:['sto'] },
  { title:'Консультации', serviceIds:['consult'] },
];

export const MASTER_SPECIALTIES = [
  { id:'electric', name:'Электрик' }, {id:'diag',name:'Диагност'},
  {id:'air',name:'Пневматика и тормоза'}, {id:'autonomy',name:'Автономщик'},
  {id:'tyre',name:'Шиномонтаж'}, {id:'hydraulics',name:'Гидравлика'}, {id:'consult',name:'Консультации'},
] as const;

/** Client-side route hint, never a permission, role or paid booking. */
export type GuestAction = ServiceId | 'inspection' | 'ecu' | 'sos' | 'air' |
  'club' | 'tech' | 'trakbot' | 'garage' | 'training';

// One destination table for successful customer login AND an already signed-in
// customer opening an external/deep public-service link. Routes are not
// permissions; the destination screen still enforces its real role checks.
export const GUEST_CUSTOMER_DESTINATIONS: Readonly<Record<GuestAction,string>> = {
  van:'#/sos/master', tow:'#/new/tow', sto:'#/services',
  consult:'#/new/consult', insurance:'#/insurance/request/new',
  parts:'#/shop', inspection:'#/garage', ecu:'#/new/ecu',
  sos:'#/sos', air:'#/air', club:'#/air',
  tech:'#/techbase/driver', garage:'#/garage',
  training:'#/training', trakbot:'#/trakbot'
};
// A public-map station is an untrusted, read-only route hint. Only a
// canonical UUID may become a station path; never accept arbitrary redirects.
export function guestMapStationChoice(id:string|null|undefined):string|undefined {
  return typeof id==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    ? 'map-'+id.toLowerCase() : undefined;
}
export function guestCustomerDestination(service: string | null | undefined, choice?:string|null): string | null {
  if (!service || !Object.prototype.hasOwnProperty.call(GUEST_CUSTOMER_DESTINATIONS,service)) return null;
  if(service==='sto' && typeof choice==='string' && choice.startsWith('sto/map-')){
    const valid=guestMapStationChoice(choice.slice('sto/map-'.length));
    if(valid)return '#/services/'+valid.slice(4)+'/public-map';
  }
  return GUEST_CUSTOMER_DESTINATIONS[service as GuestAction];
}
export function rememberGuestAction(service: GuestAction, item?: string) {
  try {
    sessionStorage.setItem('traksos.pendingLandingAction', service);
    if (item) sessionStorage.setItem('traksos.pendingCatalogChoice', service + '/' + item);
    else sessionStorage.removeItem('traksos.pendingCatalogChoice');
  } catch { /* unavailable in strict private browsing */ }
}
export function rememberGuestService(service: ServiceId | 'inspection', item?: string) {
  rememberGuestAction(service, item);
}

/** Public search uses the same service context as the promotional cards. */
export function guestExplorePath(action: GuestAction): string { return '/explore/' + action; }

const normalizeGuestSearch = (value:string) => value.toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
/** All significant words must match within one section, across its fields. */
export function guestSearchScore(query:string, title:string, hint:string, tags:string):number {
  const normalized=normalizeGuestSearch(query);
  const words=normalized.match(/[\p{L}\p{N}]+/gu) ?? [];
  if(!words.length)return 0;
  const name=normalizeGuestSearch(title);
  const corpus=normalizeGuestSearch([title,hint,tags].join(' '));
  if(!words.every(word=>corpus.includes(word)))return 0;
  return name===normalized?4:name.includes(normalized)?3:corpus.includes(normalized)?2:1;
}
