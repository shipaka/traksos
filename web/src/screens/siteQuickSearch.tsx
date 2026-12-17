import { useMemo, useState } from 'react';

export const guestTechBase={title:'ТехБаза',route:'/explore/tech'} as const;

/** Small, honest navigation search: finds only actual existing TrakSOS
 * sections/workflows. Supplier inventory is searched in the parts shop itself. */
const sections=[
  {id:'road',title:'Помощь в дороге',hint:'Вызов мастера, эвакуатора или выбор СТО',
    tags:'sos мастер эвакуатор помощь ремонт дорожная техпомощь',to:'/sos',guest:'/explore/sos',icon:'✚'},
  {id:'master',title:'Выездной мастер',hint:'Электрик, диагност, пневматика, автономка, шиномонтаж',
    tags:'выездной мастер автоэлектрик диагностика шиномонтаж пневматика',to:'/sos/master',guest:'/explore/van',icon:'⚒'},
  {id:'tow',title:'Эвакуатор',hint:'Перевозка грузового автомобиля',
    tags:'эвакуатор эвакуация транспортировка тягач грузовик',to:'/new/tow',guest:'/explore/tow',icon:'↗'},
  {id:'sto',title:'Грузовые СТО',hint:'Найти сервис или записаться на ремонт',
    tags:'рембаза техобслуживание ремонт сто станция сервис',to:'/services',guest:'/explore/sto',icon:'▣'},
  {id:'consult',title:'Консультация специалиста',hint:'Помощь мастера по телефону',
    tags:'телефон консультация специалист помощь совет',to:'/new/consult',guest:'/explore/consult',icon:'☏'},
  {id:'insurance',title:'Страхование грузовика',hint:'ОСАГО, КАСКО, груз и ответственность',
    tags:'страхование осаго каско полис страховщик страховка',to:'/insurance/request/new',guest:'/register',icon:'◇'},
  {id:'parts',title:'Запчасти и аналоги',hint:'Перейти к поиску по артикулу в магазине',
    tags:'запчасти детали аналоги магазин каталог купить артикул',to:'/shop',guest:'/register',icon:'⚙'},
  {id:'techbase',title:guestTechBase.title,hint:'Открытые карточки и схемы · без входа',
    tags:'техническая база техническая библиотека тех база',to:guestTechBase.route,guest:guestTechBase.route,icon:'▤',guestOnly:true},
  {id:'inspection',title:'Техосмотр',hint:'Ваша техника и заявки на осмотр',
    tags:'техосмотр диагностическая карта осмотр',to:'/garage',guest:'/register',icon:'✓'},
  {id:'orders',title:'Мои заявки',hint:'Активные обращения и история',
    tags:'мои заявки история статус заказы обращения',to:'/orders',guest:'/login',icon:'☷'},
  {id:'guide',title:'Помощь и подсказки',hint:'Как пользоваться TrakSOS',
    tags:'справочник руководство как работает помощь подсказки',to:'/help',guest:'/help',icon:'?'},
];

export function SiteQuickSearch({ authenticated }: { authenticated:boolean }){
  const [value,setValue]=useState('');
  const [focus,setFocus]=useState(false);
  const [activeIndex,setActiveIndex]=useState(0);
  const query=value.toLocaleLowerCase('ru').trim();
  const found=useMemo(()=>{
    if(!query)return [];
    const normalized=(text:string)=>text.toLocaleLowerCase('ru');
    const words=(text:string)=>normalized(text).match(/[\p{L}\p{N}]+/gu)??[];
    const tokens=words(query);
    return sections.filter(section=>!authenticated||!('guestOnly' in section)).map(section=>{
      const title=normalized(section.title);
      const phraseRank=title===query?0:title.startsWith(query)?1:title.includes(query)?2:
        [section.hint,section.tags].some(v=>normalized(v).includes(query))?3:5;
      if(phraseRank<5||authenticated||tokens.length<2)return {section,rank:phraseRank};
      // All words must refer to the same section; do not merge unrelated hits.
      const lexicon=words([section.title,section.hint,section.tags].join(' '));
      const rank=tokens.every(token=>lexicon.includes(token))?4:5;
      return {section,rank};
    }).filter(item=>item.rank<5).sort((a,b)=>a.rank-b.rank).slice(0,6).map(item=>item.section);
  },[query,authenticated]);
  const expanded = focus && !!query;
  const selectedIndex = Math.min(activeIndex, Math.max(0,found.length-1));
  const choose=(section:typeof sections[number])=>{
    setFocus(false);setValue('');setActiveIndex(0);
    location.hash='#'+(authenticated?section.to:section.guest);
  };
  return <div className="track-site-search"
    onBlur={event=>{
      if(!event.currentTarget.contains(event.relatedTarget as Node|null))setFocus(false);
    }}
    onKeyDown={event=>{
      if(event.key!=='Escape'||!expanded)return;
      event.preventDefault();
      event.stopPropagation();
      if(event.target instanceof Element && event.target.closest('.track-site-search-results')){
        event.currentTarget.querySelector('input')?.focus();
      }
      setFocus(false);
    }}>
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
          if(e.key==='Escape'&&!expanded)e.currentTarget.blur();
          if((e.key==='ArrowDown'||e.key==='ArrowUp')&&found.length){
            e.preventDefault();
            setFocus(true);
            setActiveIndex(current=>(current+(e.key==='ArrowDown'?1:found.length-1))%found.length);
          }
          if(e.key==='Enter'&&expanded&&found.length){
            e.preventDefault();choose(found[selectedIndex]);
          }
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
      </a>):<div className="track-site-search-empty">Раздел не найден. Попробуйте «мастер», «СТО», «запчасти» или «страхование».</div>}
    </div>}
  </div>;
}
