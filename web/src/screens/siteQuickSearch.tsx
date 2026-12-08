import { useMemo, useState, useEffect } from 'react';
import { get } from '../api.ts';
import { usePrivateRead } from './privateRead20261124.ts';

/** Small, honest navigation search: finds only actual existing TrakSOS
 * sections/workflows. Supplier inventory is searched in the parts shop itself. */
const sections=[
  {id:'road',title:'Помощь в дороге',hint:'Вызов мастера, эвакуатора или выбор СТО',
    tags:'sos мастер эвакуатор помощь ремонт дорожная техпомощь',to:'/sos',guest:'/login',icon:'✚'},
  {id:'master',title:'Выездной мастер',hint:'Электрик, диагност, пневматика, автономка, шиномонтаж',
    tags:'выездной мастер автоэлектрик диагностика шиномонтаж пневматика',to:'/sos',guest:'/login',icon:'⚒'},
  {id:'tow',title:'Эвакуатор',hint:'Перевозка грузового автомобиля',
    tags:'эвакуатор эвакуация транспортировка тягач грузовик',to:'/new/tow',guest:'/login',icon:'↗'},
  {id:'sto',title:'Грузовые СТО',hint:'Найти сервис или записаться на ремонт',
    tags:'рембаза техобслуживание ремонт сто станция сервис',to:'/services',guest:'/login',icon:'▣'},
  {id:'consult',title:'Консультация специалиста',hint:'Помощь мастера по телефону',
    tags:'телефон консультация специалист помощь совет',to:'/new/consult',guest:'/login',icon:'☏'},
  {id:'insurance',title:'Страхование грузовика',hint:'ОСАГО, КАСКО, груз и ответственность',
    tags:'страхование осаго каско полис страховщик страховка',to:'/insurance/request/new',guest:'/register',icon:'◇'},
  {id:'parts',title:'Запчасти и аналоги',hint:'Открыть магазин и проверить доступность каталога',
    tags:'запчасти детали аналоги магазин каталог купить артикул',to:'/shop',guest:'/register',icon:'⚙'},
  {id:'inspection',title:'Техосмотр',hint:'Выберите машину в гараже, затем «Страхование / техосмотр»',
    tags:'техосмотр диагностическая карта осмотр',to:'/garage',guest:'/register',icon:'✓'},
  {id:'orders',title:'Мои заявки',hint:'Активные обращения и история',
    tags:'мои заявки история статус заказы обращения',to:'/orders',guest:'/login',icon:'☷'},
  {id:'guide',title:'Помощь и подсказки',hint:'Как пользоваться TrakSOS',
    tags:'справочник руководство как работает помощь подсказки',to:'/help',guest:'/help',icon:'?'},
];

type SearchSection=typeof sections[number];
type SearchProps={authenticated:boolean;mode?:string;roles?:string[];accountId?:string;ownerId?:string|null};
const performerSections:SearchSection[]=[
  {id:'work-orders',title:'Мои заявки',hint:'Рабочие заявки и история исполнителя',tags:'заказы история работы заявки',to:'/work/jobs',guest:'/login',icon:'☷'},
  {id:'schedule',title:'График работы',hint:'Расписание исполнителя',tags:'график календарь расписание',to:'/work/me/schedule',guest:'/login',icon:'▦'},
  {id:'documents',title:'Проверка и документы',hint:'Документы исполнителя',tags:'документы верификация проверка',to:'/work/docs',guest:'/login',icon:'▣'}
];
const garage:SearchSection={id:'garage',title:'Мой гараж',hint:'Машины, документы и история',tags:'гараж транспорт техника автомобиль',to:'/garage',guest:'/login',icon:'▤'};
const techbase:SearchSection={id:'techbase',title:'ТехБаза',hint:'Справочник по технике и кодам ошибок',tags:'техбаза схемы диагностика справочник dtc',to:'/techbase/driver',guest:'/login',icon:'▣'};
const score=(s:SearchSection,q:string)=>{
  const title=s.title.toLocaleLowerCase('ru'),tags=s.tags.toLocaleLowerCase('ru'),hint=s.hint.toLocaleLowerCase('ru');
  return title===q?5:title.startsWith(q)?4:title.includes(q)?3:tags.split(' ').includes(q)?2:tags.includes(q)||hint.includes(q)?1:0;
};
export function SiteQuickSearch({authenticated,mode='client',roles=[],accountId='',ownerId}:SearchProps){
  const driver=authenticated&&(roles.includes('driver')||!!ownerId);
  const customer=authenticated&&mode==='client'&&roles.some(r=>r==='client'||r==='driver');
  const performer=authenticated&&mode==='performer'&&roles.some(r=>r==='master'||r==='tow');
  const shopAllowed=customer||performer||(authenticated&&mode==='service'&&roles.includes('service'));
  const rules=usePrivateRead<any>(()=>driver&&ownerId&&customer?get('/api/fleet/rules'):Promise.resolve(null),
    'search-rules:'+accountId+':'+(ownerId??'')+':'+mode,e=>e.type==='fleet'||e.type==='connection_restored');
  const shop=usePrivateRead<any>(()=>shopAllowed?get('/api/shop?light=1'):Promise.resolve(null),
    'search-shop:'+accountId+':'+mode,e=>e.type==='shop'||e.type==='connection_restored');
  const permission=(key:string)=>!driver||rules.data?.allow?.[key]===true;
  const catalog=useMemo(()=>{
    if(!authenticated)return sections;
    const items:SearchSection[]=[];
    if(customer){
      const guards:Record<string,string>={master:'repair',tow:'tow',sto:'service',consult:'consult',insurance:'insurance',inspection:'inspection'};
      items.push(...sections.filter(s=>s.id!=='guide'&&s.id!=='parts'&&(!guards[s.id]||permission(guards[s.id]))),garage);
    }else if(performer)items.push(...performerSections);
    if(shopAllowed&&permission('shop')){
      const parts=sections.find(s=>s.id==='parts')!;
      items.push({...parts,hint:shop.data?.enabled===true?'Поиск запчастей по артикулу в магазине':shop.data?.enabled===false?'Каталог пока закрыт · доступна история покупок':'Магазин · доступность каталога уточняется'});
    }
    const professional=roles.some(r=>['master','service','admin','moderator'].includes(r));
    if((performer||mode==='service'||mode==='admin'||mode==='moderator')&&professional)items.push({...techbase,to:'/techbase/master'});
    else if(roles.some(r=>['client','driver','tow'].includes(r))&&(customer||performer))items.push(techbase);
    if(mode==='courier')items.push({id:'deliveries',title:'Мои доставки',hint:'Список доставок курьера',tags:'доставка заявки история',to:'/courier/jobs',guest:'/login',icon:'☷'});
    if(mode==='insurer')items.push({id:'insurance-desk',title:'Страховые заявки',hint:'Кабинет страхового партнёра',tags:'осаго каско страховка',to:'/insurance/requests',guest:'/login',icon:'◇'});
    if(mode==='inspection')items.push({id:'inspection-desk',title:'Техосмотр',hint:'Кабинет оператора техосмотра',tags:'осмотр заявки',to:'/inspections',guest:'/login',icon:'✓'});
    if(mode==='service')items.push({id:'service-desk',title:'Заявки СТО',hint:'Ремонты и запись',tags:'сто сервис ремонт заявки',to:'/base/inbox',guest:'/login',icon:'▣'});
    items.push(sections.find(s=>s.id==='guide')!);
    return items;
  },[authenticated,customer,performer,shopAllowed,driver,rules.data,shop.data,mode,roles]);
  const [value,setValue]=useState('');
  const [focus,setFocus]=useState(false);
  const [activeIndex,setActiveIndex]=useState(0);
  const query=value.toLocaleLowerCase('ru').trim();
  useEffect(()=>{setFocus(false);setValue('');setActiveIndex(0);},[accountId,mode]);
  const found=useMemo(()=>query?catalog.map(s=>({s,rank:score(s,query)})).filter(x=>x.rank>0).sort((a,b)=>b.rank-a.rank).slice(0,6).map(x=>x.s):[],[query,catalog]);
  const expanded = focus && !!query;
  const selectedIndex = Math.min(activeIndex, Math.max(0,found.length-1));
  const choose=(section:typeof sections[number])=>{
    setFocus(false);setValue('');setActiveIndex(0);
    location.hash='#'+(authenticated?section.to:section.guest);
  };
  return <div className="track-site-search">
    <label className="track-site-search-wrap">
      <span className="track-site-search-icon" aria-hidden="true">⌕</span>
      <input type="search" role="combobox" value={value} autoComplete="off"
        placeholder="Найти раздел или услугу…" aria-label="Поиск разделов и услуг"
        aria-autocomplete="list"
        aria-controls={expanded?'track-search-list':undefined}
        aria-activedescendant={expanded&&found.length?`track-search-option-${found[selectedIndex].id}`:undefined}
        aria-expanded={expanded}
        onFocus={()=>setFocus(true)}
        onChange={e=>{setValue(e.target.value);setActiveIndex(0);setFocus(true);}}
        onKeyDown={e=>{
          if(e.key==='Escape'){
            if(expanded){e.preventDefault();setFocus(false);}
            else {(e.currentTarget as HTMLInputElement).blur();}
          }
          if((e.key==='ArrowDown'||e.key==='ArrowUp')&&found.length){
            e.preventDefault();
            setFocus(true);
            setActiveIndex(current=>(current+(e.key==='ArrowDown'?1:found.length-1))%found.length);
          }
          if(e.key==='Enter'&&expanded&&found.length){
            e.preventDefault();choose(found[selectedIndex]);
          }
        }}
        onBlur={e=>{
          const target=e.relatedTarget as HTMLElement|null;
          if(!target?.closest('.track-site-search-results'))setFocus(false);
        }}/>
      <span className="track-site-search-shortcut" aria-hidden="true">↵</span>
    </label>
    {expanded&&<div className="track-site-search-results" id="track-search-list"
      role="listbox" aria-label="Найденные разделы">
      {found.length?found.map((item,i)=><a key={item.id}
        id={`track-search-option-${item.id}`}
        href={'#'+(authenticated?item.to:item.guest)}
        role="option" aria-selected={selectedIndex===i}
        onMouseEnter={()=>setActiveIndex(i)}
        onClick={e=>{e.preventDefault();choose(item);}}>
        <span className="track-site-search-result-icon" aria-hidden="true">{item.icon}</span>
        <span><b>{item.title}</b><small>{item.hint}</small></span>
        <span aria-hidden="true">›</span>
      </a>):<div className="track-site-search-empty">Раздел не найден среди доступных в вашем кабинете.</div>}
    </div>}
  </div>;
}
