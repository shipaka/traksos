// Магазин: витрина, корзина, заказ; админ — выключатель, товары, заказы.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { get, post, put, del, rub, fmtTime, API_URL, getToken, getSessionEpoch, authedImage, onEvent } from '../api.ts';
import { useLoad, useAction, useMe, go, Loading, Field, Back, RubInput, useToast } from '../ui.tsx';
import { resolveTruckShopJargon, shopSearchContainsVin } from '../../../server/src/domain/shopSearchTerms.ts';
import type { PartVehicleContext } from './trakbotParts.tsx';
import { pricedPage } from '../shopPricedPage.ts';
import { readShopSuppliedReference } from '../shopSuppliedReferenceView.ts';
import { syncOfflineParts, searchOfflineParts } from '../shopOffline.ts';
import { syncOfflineReferences, searchOfflineReferences } from '../shopReferenceOffline.ts';
import { syncShopOfflineIndexes } from '../shopOfflineSyncResult.ts';
import { canOpenHistoryAnalog, isHistoryAnalogOpen, toggleHistoryAnalog, type HistoryAnalogSelection } from '../shopHistoryAnalogSelection.ts';
import { confirmsShopCheckout } from '../shopCheckoutAcknowledgement.ts';
import { readPendingCheckout, writePendingCheckout, clearPendingCheckout, checkoutFingerprint, newCheckoutKey, matchingReceipt, sameReceiptCart, mayCorrectNewCheckout, type PendingCheckout } from '../shopCheckoutRecovery.ts';
import { ShopCancellationControl } from './shopCancellationControl.tsx';
import { AdminShopCatalog } from './shopCatalogAdmin.tsx';
import {buyerPhotoState,buyerPhotoUploadPath,buyerPhotoAllowed,buyerPhotoReviewAllowed,type BuyerPhoto,type BuyerPhotoConsent,type BuyerPhotoQueueItem} from '../shopBuyerPhotoPresentation.ts';
import {galleryAngles,galleryState,galleryImagePath,galleryUploadAllowed,prepareGalleryImage,type GalleryAngle,type GalleryImage,type AdminGalleryImage} from '../shopGalleryPresentation.ts';
import {technicalDraft,serializeTechnicalDraft,technicalTextLimits,type TechnicalForm} from '../shopTechnicalEditor.ts';
import { cartStorageKey, normalizeCart, readCartFor, writeCartFor, type Cart } from '../shopCartStore.ts';
import {shopHistoryPage,shopHistoryRoute,confirmedCourierReceipt,receiptReadCurrent} from './ledgerShopHistoryPresentation20261209.ts';

/**
 * The device can be shared by a fleet owner, drivers and masters.
 * Never share one localStorage cart across their authenticated accounts.
 */
function useCart(): [Cart, (c: Cart) => void] {
  const { me } = useMe();
  const owner = me?.id ?? null;
  const session = useRef<{owner:string|null; token:string|null}>({owner,token:getToken()});
  const [cart,setCart] = useState<Cart>(()=>readCartFor(owner));
  useEffect(()=>{
    session.current={owner,token:getToken()};
    setCart(readCartFor(owner));
    const refresh=()=>setCart(readCartFor(owner));
    const current=()=>!!owner&&session.current.owner===owner&&
      !!session.current.token&&session.current.token===getToken();
    const onStorage=(event:StorageEvent)=>{
      const key=cartStorageKey(owner);
      if(current()&&key&&(event.key===key||event.key===null))refresh();
    };
    const onLocal=(event:Event)=>{
      const detail=(event as CustomEvent<{owner:string;cart:Cart}>).detail;
      // Same-tab events carry the validated cart. Private mode may forbid
      // localStorage altogether; re-reading would erase its in-memory cart.
      if(current()&&detail?.owner===owner)setCart(normalizeCart(detail.cart));
    };
    const invalidate=()=>{
      session.current={owner:null,token:null};
      setCart({});
    };
    window.addEventListener('storage',onStorage);
    window.addEventListener('traksos-cart',onLocal);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return ()=>{
      window.removeEventListener('storage',onStorage);
      window.removeEventListener('traksos-cart',onLocal);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
    };
  },[owner]);
  const update=(next:Cart)=>{
    // An old mounted page must not write account A's cart after B logs in.
    if(!owner||!session.current.token||session.current.owner!==owner||
      session.current.token!==getToken()){
      setCart({});
      return;
    }
    const safe=writeCartFor(owner,next);
    setCart(safe);
    window.dispatchEvent(new CustomEvent('traksos-cart',{detail:{owner,cart:safe}}));
  };
  // Effects run after paint. Hide data from the previous account even
  // during the first render with a different MeCtx identity.
  const visibleCart=session.current.owner===owner&&session.current.token===getToken()
    ? cart : {};
  return [visibleCart,update];
}
/**
 * Private shop responses belong to the account, token AND exact query that
 * initiated them. General useLoad deliberately keeps old data on retry errors;
 * that is unsafe for fleet orders, prices, vehicles and purchase history.
 */
function useShopPrivateLoad<T>(load:(isCurrent:()=>boolean)=>Promise<T>, deps:unknown[],
  eventFilter?:(e:any)=>boolean) {
  const {me}=useMe();
  const actor=me?.id??null, token=getToken();
  const [refresh,setRefresh]=useState(0);
  const key=JSON.stringify([actor,token,...deps,refresh]);
  const activeIdentity=useRef({actor,token,key});
  activeIdentity.current={actor,token,key};
  const [result,setResult]=useState<{
    key:string;data:T|null;error:string|null
  }>({key:'',data:null,error:null});
  const fnRef=useRef(load);
  fnRef.current=load;
  useEffect(()=>{
    let alive=true;
    setResult({key,data:null,error:null});
    if (!actor||!token) {
      setResult({key,data:null,error:'Для доступа войдите в кабинет'});
      return ()=>{alive=false};
    }
    // Freeze the loader for this query. A queued microtask must not dispatch
    // the next render's loader with this render's identity or a new bearer.
    const request=fnRef.current;
    const isCurrent=()=>alive&&getToken()===token&&
      activeIdentity.current.actor===actor&&activeIdentity.current.token===token&&
      activeIdentity.current.key===key;
    void (async()=>{
      try{
        // Retain deferred dispatch, but recheck identity before network I/O.
        await Promise.resolve();
        if(!isCurrent())return;
        const data=await request(isCurrent);
        if(isCurrent())setResult({key,data,error:null});
      }catch(error){
        if(isCurrent())
          setResult({key,data:null,error:error instanceof Error?error.message:'Не удалось загрузить данные'});
      }
    })();
    return ()=>{alive=false};
  },[key]);
  useEffect(()=>{
    const invalidate=()=>setRefresh(n=>n+1);
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return ()=>{
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
    };
  },[]);
  useEffect(()=>eventFilter?onEvent((event:any)=>{
    if(eventFilter(event))setRefresh(n=>n+1);
  }):undefined,[actor,token,...deps]);
  return {
    data:result.key===key?result.data:null,
    error:result.key===key?result.error:null,
    reload:()=>setRefresh(n=>n+1),
  };
}

// Separate explicit reference screen: typing here cannot invoke the supplier
// search. The account/query-keyed loader discards stale async responses.
type DiagnosticReference = {brand:string;article:string;family:string;sourceUrl:string};
function DiagnosticReferenceScreen({initial,category,back}:{initial:string;category:string;back:()=>void}){
  const validNumber=(v:string)=>!(/[^0-9 ]/.test(v))&&/^[0-9]+(?: [0-9]+)*$/.test(v)&&v.length<=21&&/^[0-9]{9,11}$/.test(v.replace(/ /g,''));
  const [input,setInput]=useState(validNumber(initial)?initial:'');
  const {me}=useMe();
  const actor=me?.id??null, token=getToken();
  const [submitted,setSubmitted]=useState<{article:string;actor:string|null;token:string|null}|null>(null);
  const exact=validNumber(input)?input.replace(/ /g,''):'';
  const active=!!submitted&&submitted.article===exact&&submitted.actor===actor&&submitted.token===token&&!!actor&&!!token;
  const data=useShopPrivateLoad<{enabled:boolean;diagnosticReferences:DiagnosticReference[]}>(()=>
    active?get<unknown>('/api/shop/catalog/search?reference=diagnostic&q='+encodeURIComponent(exact)+'&category='+encodeURIComponent(category)+'&page=0').then(raw=>{
      const r=raw as {enabled?:unknown;diagnosticReferences?:unknown}|null;
      const valid=(x:unknown):x is DiagnosticReference=>{
        if(!x||typeof x!=='object')return false;
        const entry=x as DiagnosticReference;
        if(!['HALDEX','WABCO'].includes(entry.brand)||entry.article!==exact||
          !['EB+ Gen1','EB+ Gen2','EB+ Gen3','EB+ 4.0','iEBS'].includes(entry.family)||typeof entry.sourceUrl!=='string')return false;
        try{const u=new URL(entry.sourceUrl);return u.protocol==='https:'&&['www.haldex.com','aftermarket.zf.com'].includes(u.hostname)&&!u.username&&!u.password&&!u.port;}catch{return false;}
      };
      if(typeof r?.enabled!=='boolean'||!Array.isArray(r.diagnosticReferences)||
        r.diagnosticReferences.length>1||(!r.enabled&&r.diagnosticReferences.length!==0)||!r.diagnosticReferences.every(valid))
        throw new Error('Сервер пока не поддерживает справочник диагностики');
      return {enabled:r.enabled,diagnosticReferences:r.diagnosticReferences};
    }):Promise.resolve({enabled:true,diagnosticReferences:[]}),
    [active,exact,category], e=>e.type==='shop');
  const entries=active&&data.data?.enabled?data.data.diagnosticReferences.filter(x=>x.article===exact):[];
  return <main className="track-shop-home shop-buyer">
    <button className="parts-back" type="button" onClick={back}>← К магазину</button>
    <section className="card stack" aria-label="Справочник диагностики">
      <h1>Проверка номера в справочнике диагностики</h1>
      <p className="note">Только точные номера узлов прицепов. Справка не подтверждает применяемость, наличие или возможность заказа.</p>
      <form className="stack" onSubmit={e=>{e.preventDefault();if(!exact)return;if(active)data.reload();else setSubmitted({article:exact,actor,token});}}>
        <Field label="Точный номер детали"><input aria-label="Точный номер детали" className="field" inputMode="numeric" maxLength={21} value={input} onChange={e=>{setInput(e.target.value);setSubmitted(null);}} placeholder="9–11 цифр" /></Field>
        <button className="btn small" disabled={!exact}>Проверить номер</button>
      </form>
      {active&&data.error&&<p role="alert" className="note">{data.error}</p>}
      {active&&!data.data&&!data.error&&<p role="status">Проверяем справочник…</p>}
      {active&&data.data&&!data.data.enabled&&<p role="status">Справочник сейчас закрыт.</p>}
      {active&&data.data?.enabled&&entries.length===0&&<p role="status">Точного номера в справочнике диагностики пока нет.</p>}
      {entries.map(x=><article className="card stack" key={x.brand+x.article}>
        <strong>{x.brand} · {x.article}</strong><span>{x.family}</span>
        <span className="note">Справочная запись, не товар. Применяемость не подтверждена.</span>
        <a href={x.sourceUrl} target="_blank" rel="noopener noreferrer">Источник производителя ↗</a>
      </article>)}
    </section>
  </main>;
}

const photoUrl = (p: any) => `${API_URL}/api/shop/products/${p.id}/photo?v=${p.photoVersion}`;
const STATUS_TONE: Record<string, string> = { new: 'accent', confirmed: 'accent', ready: 'good', shipped: 'accent', done: '', cancelled: 'bad' };
const DELIVERY: Record<string, string> = { pickup: 'Самовывоз', delivery: 'Доставка', master: 'С мастером на заявке' };
// Navigation passes opaque IDs, never VIN, vehicle details or customer information.
const partsContext = () => new URLSearchParams(location.hash.split('?')[1] ?? '');
const partsContextSuffix = (params: URLSearchParams) => {
  const bookingId = params.get('bookingId'), vehicleId = params.get('vehicleId'),trailerId=params.get('trailerId');
  return bookingId ? '?bookingId=' + encodeURIComponent(bookingId)
    : trailerId ? '?trailerId='+encodeURIComponent(trailerId) : vehicleId ? '?vehicleId=' + encodeURIComponent(vehicleId) : '';
};

function Thumb({ p, size = 56 }: { p: any; size?: number }) {
  return p.hasPhoto
    ? <img src={photoUrl(p)} alt="" loading="lazy" decoding="async" width={size} height={size} style={{ borderRadius: 12, objectFit: 'cover', flex: 'none', background: 'var(--bg-2)' }} />
    : <div aria-hidden="true" style={{ width: size, height: size, borderRadius: 12, background: 'var(--bg-2)', display: 'grid', placeItems: 'center', flex: 'none', fontSize: 22 }}>🔧</div>;
}

const partIcons={
  truck:'M2 5h12v12H9m-4 0H2V5Zm12 4h4l4 5v3h-2m-4 0h-2m-5 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0m11 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  trailer:'M2 4h20v11H2ZM4 15v4m4-4v4m9-2a2 2 0 1 1-4 0 2 2 0 0 1 4 0m4 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  universal:'M3 8h18v12H3ZM8 8V5h8v3M3 13h18m-10-2v4h2v-4Z',
  brakes:'M19 11a8 8 0 1 1-6-7.75 M12 9a3 3 0 1 0 .1 0 M15 2l-1 5 3 3 5-1a10 10 0 0 0-7-7Z M6 13h.1 M11 18h.1',
  filtration:'M5 5h14v12l-3 4H8l-3-4V5ZM4 5h16M8 2h8M9 9v7m3-7v7m3-7v7',
  electric:'M14 2 4 14h7l-1 8 10-12h-7Z',
  light:'M14 5C2 4 2 20 14 19ZM18 7l4-2m-4 7h4m-4 5 4 2',
  air:'M2 8h13a3 3 0 1 0-3-3M2 12h17a2 2 0 1 1-2 2M2 16h8a3 3 0 1 1-3 3',
  trailer_lights:'M2 5h20v11H2ZM5 16v2a2 2 0 0 0 4 0v-2m2 0v2a2 2 0 0 0 4 0v-2m4-8v4',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM16 16l6 6',
  cart:'M2 3h3l3 13h11l3-10H6M10 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0m10 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
  part:'M4 7l8-5 8 5v10l-8 5-8-5ZM4 7l8 5 8-5m-8 5v10M8 4.5l8 5',
};
function PartIcon({kind}:{kind:string}){
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={partIcons[kind as keyof typeof partIcons]??partIcons.part}/>
  </svg>;
}
function ShopArt({kind}:{kind:'cart'|'history'|'lab'|'camera'}){
 return <span aria-hidden="true" className={'journey-art journey-'+kind} style={{backgroundImage:"url(feature-art/shop-journey.webp)"}}/>;
}
// Category illustrations only. Never substitute them for a product photograph.
const categoryArt:Record<string,number>={
 engine:0,fuel:1,cooling:2,filtration:3,transmission:4,drivetrain:5,brakes:6,steer:7,
 suspension:8,electric:9,sensors:10,exhaust:11,hydraulic:12,cabin:13,wheels:14,
 truck:13,trailer:15,universal:29,trailer_axles:16,trailer_brakes:31,trailer_ebs:10,
 trailer_suspension:17,trailer_coupling:18,trailer_body:19,trailer_lights:20,
 trailer_air:21,trailer_wheels:14,socket:22,plug:23,cable:24,light:25,fuse:26,
 fasteners:30,bearings:27,climate:2,air:21,seals:27,tools:28,kit:29,other:30
};
function CategoryArt({item}:{item:string}){
 const n=categoryArt[item]??30;
 return <span aria-hidden="true" className="parts-art"
   style={{backgroundImage:'url(feature-art/shop-'+(n>=16?'extras':'categories')+'.webp)',backgroundPosition:(n%4)*100/3+'% '+(Math.floor(n/4)%4)*100/3+'%'}}/>;
}
const groupCopy:Record<string,string>={truck:'Двигатель, тормоза, подвеска',trailer:'Оси, пневматика, свет',universal:'Инструменты, крепёж, электрика'};
const sectionLabels:Record<string,string>={truck:'Грузовик',trailer:'Прицеп',universal:'Универсальные'};
const sectionHints:Record<string,string>={
  fasteners:'болты гайки винты шайбы хомуты заклепки',bearings:'подшипники втулки шарниры',climate:'печка климат отопитель кондиционер',
  engine:'мотор поршень гильза турбина',fuel:'тнвд насос форсунка бак',cooling:'радиатор помпа термостат',
  filtration:'масло расходники фильтр',transmission:'коробка сцепление кпп',drivetrain:'кардан мост редуктор',
  brakes:'колодки суппорт диск барабан тормоза abs ebs',steer:'тяга гур руль',suspension:'рессора амортизатор пневмоподушка',
  electric:'стартер генератор аккумулятор электрика',sensors:'датчик',exhaust:'глушитель',hydraulic:'гидроцилиндр насос',
  cabin:'зеркало дверь стекло',wheels:'ступица подшипник колесо шина',
  trailer_axles:'ось',trailer_brakes:'колодки суппорт диск барабан тормоза',trailer_ebs:'абс ебс модулятор',
  trailer_suspension:'рессора амортизатор пневмоподушка',trailer_coupling:'шкворень сцепка',
  trailer_lights:'фонарь стоп габарит',trailer_air:'клапан шланг',trailer_body:'петля замок',
  trailer_wheels:'ступица подшипник колесо шина',socket:'розетка',plug:'штекер фишка разъем',cable:'перекидка кабель провод',
  light:'фонарь лампа фара',air:'клапан шланг воздух',seals:'кольцо сальник',tools:'ключ домкрат',
};
const sectionTypes:Record<string,string>={
  engine:'Поршень|Гильза|Кольца|Вкладыши|Распредвал|Турбина|Ремень|Ролик|Опора двигателя|Масляный насос',
  fuel:'Форсунка|ТНВД|Топливный насос|Топливная трубка|Сепаратор|Топливный бак|Крышка бака',
  cooling:'Радиатор|Помпа охлаждения|Термостат|Патрубок|Вентилятор|Вискомуфта|Расширительный бачок',
  filtration:'Масляный фильтр|Топливный фильтр|Воздушный фильтр|Салонный фильтр|Масло|Антифриз|Смазка',
  transmission:'Диск сцепления|Корзина сцепления|Выжимной подшипник|ПГУ|Маховик|Синхронизатор|Кулиса',
  drivetrain:'Кардан|Крестовина|Подвесной подшипник|Редуктор|Полуось|Фланец',
  brakes:'Колодки|Диск|Барабан|Суппорт|Ремкомплект суппорта|Тормозная камера|Энергоаккумулятор|Датчик ABS',
  steer:'Рулевая тяга|Наконечник|Рулевой редуктор|Насос ГУР|Шкворень|Бачок ГУР',
  suspension:'Рессора|Стремянка|Амортизатор|Пневмоподушка подвески|Сайлентблок|Реактивная тяга|Стабилизатор',
  electric:'Стартер|Генератор|Аккумулятор|Выключатель массы|Реле|Замок зажигания|Проводка',
  sensors:'Датчик давления|Датчик температуры|Датчик скорости|Датчик уровня|Датчик износа|Блок управления',
  exhaust:'Глушитель|Гофра|Хомут|Датчик NOx|Насос AdBlue|Форсунка AdBlue|Сажевый фильтр',
  hydraulic:'Гидроцилиндр|Гидронасос|Рукав высокого давления|Распределитель|Гидробак|Быстросъём',
  cabin:'Зеркало|Стекло|Ручка двери|Бампер|Крыло|Щётка стеклоочистителя|Пневмоподушка кабины|Отопитель',
  wheels:'Ступица|Подшипник|Шпилька|Гайка|Колёсный диск|Шина|Вентиль',
  trailer_axles:'Ось|Цапфа|Балка|Втулка|Кронштейн оси',
  trailer_brakes:'Колодки|Суппорт|Диск|Барабан|Энергоаккумулятор|Тормозная камера|Регулировочный рычаг',
  trailer_ebs:'Модулятор|Датчик ABS|Кабель EBS|Кольцо ABS|Датчик нагрузки|Датчик уровня пола',
  trailer_suspension:'Рессора|Пневмоподушка подвески|Амортизатор|Сайлентблок|Кран уровня пола|Подъём оси',
  trailer_coupling:'Шкворень|Сцепная петля|Дышло|Замок сцепки|Опорная стойка',
  trailer_body:'Петля|Замок ворот|Ролик шторы|Тент|Стойка|Крыло|Брызговик|Отбойник',
  trailer_lights:'Фонарь задний|Габарит|Подсветка номера|Указатель поворота|Фонарь контурный|Светоотражатель',
  trailer_air:'Клапан|Шланг|Фитинг|Ресивер|Соединительная головка|Кран растормаживания',
  trailer_wheels:'Ступица|Подшипник|Колпак|Шпилька|Гайка|Диск|Шина',
  socket:'Розетка EBS|Розетка 7|Розетка 15|Крышка розетки',
  plug:'Вилка|Штекер|Колодка|Контакт|Корпус разъёма|Переходник',
  cable:'Перекидка|Кабель EBS|Силовой кабель|Провод|Жгут|Гофра',
  light:'Фара|Лампа|Фонарь|Прожектор|Маяк|Подсветка',
  fuse:'Предохранитель|Держатель|Блок предохранителей|Плавкая вставка',
  air:'Компрессор|Осушитель пневматики в сборе|Картридж осушителя пневматики|Шланг|Фитинг|Клапан|Манометр',
  seals:'Прокладка|Сальник|Манжета|Уплотнительное кольцо|Герметик',
  tools:'Ключ|Домкрат|Головка|Съёмник|Трос|Упор|Мультиметр|Фонарь ручной',
  kit:'Набор инструмента|Набор предохранителей|Набор ламп|Ремкомплект',
  fasteners:'Болт|Гайка|Винт|Шайба|Хомут|Стопорное кольцо|Заклёпка',
  bearings:'Подшипник|Втулка|Шарнир|Роликоподшипник|Игольчатый подшипник|Шариковый подшипник',
  climate:'Радиатор отопителя|Вентилятор отопителя|Шланг отопителя|Конденсер',
  other:'Стяжка|Изолента|Очиститель',
};
const cleanSection=(value:string)=>value.toLowerCase().replace(/ё/g,'е').trim();
function matchSection(key:string,title:string,input:string){
  const text=cleanSection(title+' '+(sectionHints[key]??'')+' '+(sectionTypes[key]??''));
  return cleanSection(input).split(/\s+/).every(word=>text.includes(word));
}

type LivePart={brand:string;article:string;name:string;price:number;category:string;original:boolean;oeBrand:string;oeArticle:string};
function LivePartCard({part,scoped}:{part:LivePart;scoped:boolean}){
  const [copy,setCopy]=useState('');
  return <article className="card shop-result shop-quote">
    <div className="shop-identity">
      <span className="quote-brand">{part.brand.length<=10?part.brand:part.brand.split(' ')[0].slice(0,8)}</span>
      <div>
        <span className="quote-kind">{part.original?(scoped?'Сверенный заводской номер':'В наличии'):'Аналог для '+part.oeBrand+' '+part.oeArticle}</span>
        <b>{part.name}</b>
        <div className="note">{part.brand.length>10?part.brand+' · ':''}{part.article}</div>
      </div>
    </div>
    <div className="shop-heading shop-buy">
      <strong>{rub(part.price)}</strong>
      <button type="button" className="btn ghost small" onClick={async()=>{
        try{await navigator.clipboard.writeText(part.brand+' '+part.article);setCopy('Скопировано');}
        catch{setCopy(part.brand+' '+part.article);}
      }}>Скопировать номер</button>
    </div>
    <span className="note" role="status">{copy||(part.original?'Есть на складе':'Перед заказом сверьте комплектацию')}</span>
  </article>;
}

function OfferHint({state,failed,loading}:{state?:string;failed:boolean;loading:boolean}){
  if(!state&&!failed&&!loading)return null;
  return <span className="note" role="status">{loading?'Проверяем склад поставщика…':
    state==='available'?'Поставщик подтвердил остаток. Срок уточняется.':
    state==='unavailable'?'У поставщика сейчас нет остатка.':'Остаток поставщика пока не подтверждён.'}</span>;
}

function GalleryCover({id,imageId,category}:{id:string;imageId:string;category:string}){
  const node=useRef<HTMLSpanElement>(null);
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    if(!node.current||!window.IntersectionObserver){setVisible(true);return;}
    const watcher=new IntersectionObserver(rows=>{
      if(rows.some(row=>row.isIntersecting)){setVisible(true);watcher.disconnect();}
    });
    watcher.observe(node.current);
    return ()=>watcher.disconnect();
  },[]);
  return <span ref={node} className="shop-cover">{visible?<GalleryPhoto productId={id}
    image={{id:imageId,angle:'other',width:56,height:56}} compact/>:<PartIcon kind={category}/>}</span>;
}
function CatalogThumb({ product }: { product: any }) {
  const src = product.hasPhoto ? photoUrl(product) : '';
  const [failedSrc, setFailedSrc] = useState('');
  return <div className="shop-thumb" style={{ width: 56, height: 56, borderRadius: 12, background: 'var(--bg-2)',
    display: 'grid', placeItems: 'center', overflow: 'hidden', fontSize: 22 }}>
    {src && failedSrc !== src
      ? <img src={src} alt="" loading="lazy" decoding="async" width={56} height={56}
          onError={() => setFailedSrc(src)} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      : product.galleryId?<GalleryCover key={product.galleryId} id={product.id} imageId={product.galleryId} category={product.category}/>
      : <PartIcon kind={product.category}/>}
  </div>;
}

function GalleryPhoto({productId,image,admin=false,onReady,sourcePath,compact=false}:{compact?:boolean;productId:string;image:GalleryImage;admin?:boolean;onReady?:()=>void;sourcePath?:string}){
  const [url,setUrl]=useState<string|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
  const token=getToken(),epoch=getSessionEpoch();
  useEffect(()=>{
    const controller=new AbortController();let alive=true,objectUrl:string|null=null;
    const invalidate=()=>{alive=false;controller.abort();if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}setUrl(null);};
    setUrl(null);setError('');
    void authedImage(sourcePath??galleryImagePath(productId,image.id,admin),{signal:controller.signal,allowedMimeTypes:['image/png']}).then(value=>{
      if(!alive||getToken()!==token||getSessionEpoch()!==epoch){URL.revokeObjectURL(value);return;}
      objectUrl=value;setUrl(value);
    }).catch(e=>{if(alive&&!controller.signal.aborted)setError(e instanceof Error?e.message:'Не удалось загрузить фото');});
    window.addEventListener('traksos-auth-session-change',invalidate);
    return ()=>{alive=false;controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);window.removeEventListener('traksos-auth-session-change',invalidate);};
  },[productId,image.id,admin,token,epoch,retry,sourcePath]);
  if(compact)return url?<img src={url} alt="Фото детали" width={56} height={56} style={{objectFit:'contain'}}/>:<PartIcon kind="part"/>;
  return url?<img src={url} alt={galleryAngles[image.angle]} onLoad={onReady} style={{width:'100%',maxHeight:340,objectFit:'contain',borderRadius:8}}/>
    :<div className="stack"><Loading error={error||null}/>{error&&<button type="button" className="btn ghost small" onClick={()=>setRetry(x=>x+1)}>Повторить загрузку фото</button>}</div>;
}
function ProductGallery({productId}:{productId:string}){
 const data=useShopPrivateLoad<{enabled:boolean;items:GalleryImage[]}>(()=>get('/api/shop/products/'+encodeURIComponent(productId)+'/gallery'),[productId]);
 const [selected,setSelected]=useState<string|null>(null);
 if(!data.data)return <div className="stack"><Loading error={data.error}/>{data.error&&<button className="btn ghost small" onClick={data.reload}>Обновить галерею</button>}</div>;
 if(!data.data.enabled||!data.data.items.length)return <span className="note">Дополнительных проверенных фотографий пока нет.</span>;
 const item=data.data.items.find(x=>x.id===selected)??data.data.items[0];
 return <div className="stack" style={{gap:8}}>
   <GalleryPhoto key={item.id} productId={productId} image={item}/>
   <span className="note">{galleryAngles[item.angle]} · {data.data.items.indexOf(item)+1} / {data.data.items.length}</span>
   <div className="row" style={{flexWrap:'wrap'}}>{data.data.items.map((x,i)=><button type="button" key={x.id} className="chip" aria-pressed={x.id===item.id} onClick={()=>setSelected(x.id)}>{i+1}. {galleryAngles[x.angle]}</button>)}</div>
   <span className="note">Сравните маркировку, подключение и комплектность. Фотография сама по себе не подтверждает применимость к VIN.</span>
   <button className="btn ghost small" onClick={data.reload}>Обновить фотографии</button>
 </div>;
}
const technicalConnections:Record<string,string>={connector:'Разъём',bare_wires:'Провода',screw_terminals:'Винтовые клеммы',other:'Другой'};
const technicalSides:Record<string,string>={left:'Левая',right:'Правая',both:'Обе стороны',center:'Центр',not_applicable:'Не применяется'};
const emptyTechnical=()=>({voltage:'',contactCount:'',connection:'',side:''});
function ProductTechnicalDetails({id,open}:{id:string;open:boolean}){
 const detail=useShopPrivateLoad<any>(()=>open?get('/api/shop/products/'+encodeURIComponent(id)+'/technical-specs'):Promise.resolve(null),[id,open]);
 if(!open)return null;
 if(!detail.data)return <div className="stack"><Loading error={detail.error}/>{detail.error&&<button className="btn ghost small" onClick={detail.reload}>Повторить загрузку</button>}</div>;
 const a=detail.data.attributes;
 if(!a)return <span className="note">Технические характеристики пока не подтверждены.</span>;
 const rows:[string,unknown][]=[
 ['Напряжение',a.voltages?.join(' / ')&&a.voltages.join(' / ')+' В'],['Контакты',a.contactCount],
 ['Подключение',technicalConnections[a.connection]],['Тип разъёма',a.connectorType||(a.connection==='connector'?'Не подтверждён':null)],['Стандарт',a.standard],
 ['Сторона',technicalSides[a.side]],['Длина',a.lengthMm!==undefined?a.lengthMm+' мм':null],
 ['Ширина',a.widthMm!==undefined?a.widthMm+' мм':null],['Высота',a.heightMm!==undefined?a.heightMm+' мм':null],
 ['Крепление',a.mounting],['Межосевое расстояние',a.mountingPitchMm!==undefined?a.mountingPitchMm+' мм':null],
 ['В комплекте',a.includedItems?.join(', ')||(a.connection==='connector'?'Не подтверждено':null)],['Не входит в комплект',a.excludedItems?.join(', ')],
 ['Ответный разъём',a.matingConnector||(a.connection==='connector'?'Не подтверждён':null)],['Примечание',a.notes],
 ];
 return <div className="stack journey-specs">{rows.filter(([,v])=>v!==undefined&&v!==null&&v!=='').map(([label,v])=><span key={label} className="note"><b>{label}:</b> {String(v)}</span>)}<small className="note">Остальные параметры неизвестны. Применимость к конкретной машине проверяется отдельно.</small></div>;
}
function BuyerCard(){
  const {me}=useMe();
  if(!me)return null;
  const title=me.owner_id ? 'Заказ для автопарка' : me.company_name || me.name || 'Мой кабинет';
  return <div className="shop-account">
    <span className="note">Покупатель</span>
    <strong>{title}</strong>
    {(me.owner_id||me.company_name)&&me.name&&<span className="note">Оформляет {me.name}</span>}
  </div>;
}

const canChooseTrailer=(me:ReturnType<typeof useMe>['me'])=>
  !!me&&!me.owner_id&&me.roles.includes('client')&&!me.roles.includes('driver');

function GaragePicker({article,selected}:{article:string;selected:string}){
  const {me}=useMe();
  const trailersAllowed=canChooseTrailer(me);
  const vehicles=useShopPrivateLoad<any[]>(()=>get('/api/vehicles'),[]);
  const trailers=useShopPrivateLoad<{items:any[]}>(()=>trailersAllowed
    ?get('/api/me/mini-trailers'):Promise.resolve({items:[]}),[trailersAllowed]);
  const availableVehicles=vehicles.data??[];
  const availableTrailers=(trailers.data?.items??[]).filter(t=>!t.archived_at);
  const known=availableVehicles.some(v=>selected==='?vehicleId='+encodeURIComponent(v.id))||
    availableTrailers.some(v=>selected==='?trailerId='+encodeURIComponent(v.id));
  const options=(rows:any[],kind:string)=>rows.map(v=>
    <option key={v.id} value={kind+'='+encodeURIComponent(v.id)}>
      {[v.brand,v.model,v.year,v.plate||v.trailer_plate].filter(Boolean).join(' · ') || 'Без названия'}
    </option>);
  return <div className="stack">
    <select className="field" aria-label="Техника из гаража" value={selected.slice(1)}
      onChange={e=>{
        const next=new URLSearchParams(e.target.value);
        if(article)next.set('article',article);
        go('shop/parts'+(next.toString()?'?'+next.toString():''));
      }}>
      <option value="">Без привязки к технике</option>
      {selected&&!known&&<option disabled value={selected.slice(1)}>Техника из ссылки</option>}
      <optgroup label="Машины">{options(availableVehicles,'vehicleId')}</optgroup>
      {trailersAllowed&&<optgroup label="Прицепы">{options(availableTrailers,'trailerId')}</optgroup>}
    </select>
    {vehicles.error&&<button className="btn ghost small" onClick={vehicles.reload}>Повторить загрузку машин</button>}
    {trailers.error&&<button className="btn ghost small" onClick={trailers.reload}>Повторить загрузку прицепов</button>}
    <a className="note" href="#/garage">Открыть гараж</a>
  </div>;
}

function ShopEntrance(){
  const [cart]=useCart();
  const count=Object.values(cart).reduce((a,b)=>a+b,0);
  return <main className="shop-buyer shop-entrance">
    <div className="shop-heading shop-title">
      <a href="#/">← На рабочий стол</a>
      <a href="#/shop/cart">Корзина · {count}</a>
    </div>
    <div className="shop-portals">
      <a className="shop-portal" href="#/shop/parts">
        <img alt="" src="feature-art/traksos-feature-parts-desktop-20261122.webp"/>
        <div><h2>Магазин</h2>
          <p>Запчасти для грузовиков и прицепов, расходники и инструменты</p>
          <span>Открыть каталог <b aria-hidden="true">→</b></span>
        </div>
      </a>
      <a className="shop-portal shop-lab" href="#/shop/traksos">
        <img alt="" src="feature-art/traksos-feature-tech-desktop-20261122.webp"/>
        <div><h2>Магазин и разработки TrakSOS</h2>
          <p>Наши устройства и полезные решения для водителей и мастеров</p>
          <span>Смотреть разработки <b aria-hidden="true">→</b></span>
        </div>
      </a>
    </div>
    <a className="shop-purchases" href="#/shop/history">Мои покупки <span aria-hidden="true">→</span></a>
  </main>;
}

type ShopProps={renderPartsAssistant?:(vehicle:PartVehicleContext|undefined,key:string)=>ReactNode};
export function Shop(props:ShopProps={}) {
  const path=location.hash.split('?')[0];
  const params=partsContext();
  if((path==='#/shop'||path==='#/shop/')&&!partsContextSuffix(params)&&!params.has('article'))return <ShopEntrance/>;
  const lab=path==='#/shop/traksos';
  return <ShopCatalog key={lab?'lab':'parts'} {...props} lab={lab}/>;
}

function ShopCatalog({renderPartsAssistant,lab}:ShopProps & {lab:boolean}) {
  const {me,mode}=useMe();
  const [choosing,setChoosing]=useState(false);
  const params = lab?new URLSearchParams():partsContext();
  const contextBookingId = params.get('bookingId');
  const contextTrailerId = contextBookingId ? null : params.get('trailerId');
  const contextVehicleId = contextBookingId || contextTrailerId ? null : params.get('vehicleId');
  const contextSuffix = partsContextSuffix(params);
  useEffect(()=>setChoosing(false),[contextSuffix]);
  const contextualVehicle = useShopPrivateLoad<{vehicle:any;kind:'vehicle'|'trailer'|null}>(async () => {
    if(contextBookingId){
      const b=await get('/api/bookings/' + encodeURIComponent(contextBookingId));
      return {vehicle:b?.trailer??b?.vehicle??null,kind:b?.trailer?'trailer':b?.vehicle?'vehicle':null};
    }
    return {vehicle:contextTrailerId ? (await get('/api/me/mini-trailers')).items?.find((t:any)=>t.id===contextTrailerId&&!t.archived_at)??null
      : contextVehicleId ? (await get<any[]>('/api/vehicles')).find((v:any) => v.id === contextVehicleId) ?? null
      : null,kind:contextTrailerId?'trailer':contextVehicleId?'vehicle':null};
  }, [contextBookingId, contextVehicleId,contextTrailerId]);
  const vehicle = contextualVehicle.data?.vehicle;
  const vehicleLabel = [vehicle?.brand, vehicle?.model, vehicle?.year].filter(Boolean).join(' ');
  const garageKey = contextTrailerId ? 'trailer-'+encodeURIComponent(contextTrailerId)
    : contextVehicleId ? encodeURIComponent(contextVehicleId) : null;
  const hasGarageContext = Boolean(vehicle && garageKey);
  const historyHref = hasGarageContext ? '#/shop/history/'+garageKey : '#/shop/history';
  const c = useShopPrivateLoad<any>(() => get('/api/shop?light=1'), []);
  const contextualBanner = (contextBookingId || contextVehicleId || contextTrailerId) && (
    <section className="card col" aria-label="Подбор запчастей для техники">
      {(!c.data?.enabled||contextBookingId)&&<b>{contextBookingId ? 'Запчасти для ремонтной заявки СТО' : contextTrailerId ? 'Запчасти для прицепа' : 'Запчасти для моей техники'}</b>}
      <span className="note" role="status">{contextualVehicle.error
        ? contextTrailerId ? 'Не удалось проверить данные прицепа.' : 'Не удалось проверить данные машины.'
        : !contextualVehicle.data ? contextTrailerId ? 'Проверяем данные прицепа…' : 'Проверяем данные автомобиля…'
        : !vehicle ? contextTrailerId ? 'Прицеп недоступен. Выберите другой прицеп в гараже.' : 'Машина недоступна. Выберите другую машину в гараже.'
        : vehicleLabel || (contextTrailerId ? 'Прицеп из гаража' : 'Автомобиль из заявки')}</span>
      {contextualVehicle.error && <button type="button" className="btn ghost small" onClick={contextualVehicle.reload}>{contextTrailerId ? 'Повторить проверку прицепа' : 'Повторить проверку машины'}</button>}
      {c.data?.enabled && vehicle && <span className="note">Только детали с подтверждённой применяемостью.{contextBookingId?' Детали не добавляются в ремонт автоматически.':''}</span>}
      {contextBookingId ? <a className="note" href={'#/booking/'+encodeURIComponent(contextBookingId)}>К заявке СТО</a>
        : hasGarageContext
          ? <a className="note" href={'#/garage/'+garageKey}>{contextTrailerId ? 'К карточке прицепа' : 'К карточке машины'}</a>
          : <a className="note" href="#/garage">{contextTrailerId ? 'Выбрать прицеп в гараже' : 'Выбрать машину в гараже'}</a>}
    </section>
  );
  const [cart, setCart] = useCart();
  const [inStock,setInStock]=useState(false);
  const [panel,setPanel]=useState<'filters'|'catalog'|null>(null);
  const [diagnosticOpen,setDiagnosticOpen]=useState<{actor:string;token:string}|null>(null);
  const results=useRef<HTMLDivElement>(null);
  const [groupId,setGroupId]=useState('');
  const [sectionTerm,setSectionTerm]=useState('');
  const sectionSearchField=useRef<HTMLInputElement>(null);
  const [cat, setCat] = useState(lab?'traksos':'all');
  const [technical,setTechnical]=useState(emptyTechnical);
  const technicalQuery=new URLSearchParams(Object.entries(technical).filter(([,v])=>v!=='')).toString();
  const technicalActive=!!technicalQuery;
  const scoped=!!contextSuffix;
  const liveOnly=scoped||lab||technicalActive||inStock;
  const targetQuery=scoped?'&'+contextSuffix.slice(1):'';
  const selectCategory=(key:string)=>{setCat(lab?'traksos':key);setSectionTerm('');setPage(0);setPanel(null);};
  const clearFilters=()=>{selectCategory('all');setTechnical(emptyTechnical());setInStock(false);};
  const rawArticle = params.get('article') ?? '';
  const article = /^[A-Za-z0-9][A-Za-z0-9 ._/+-]{1,39}$/.test(rawArticle) ? rawArticle : '';
  const example = params.get('example') === '1' && !!article;
  const diagnosticAllowed=!lab&&!scoped&&!example&&!technicalActive&&!inStock&&['all','trailer_ebs'].includes(cat);
  const diagnosticActive=diagnosticAllowed&&diagnosticOpen?.actor===me?.id&&diagnosticOpen?.token===getToken()&&!!diagnosticOpen&&!!c.data?.enabled;
  useEffect(()=>{if(!diagnosticActive)setDiagnosticOpen(null);},[diagnosticActive]);
  // The contextual read above is keyed to the current account and route.
  // Never reuse a VIN, plate, booking identifier or supplier field in chat.
  const textPart=(x:unknown)=>typeof x==='string'&&!shopSearchContainsVin(x)?x.trim().slice(0,60):'';
  const garagePartVehicle:PartVehicleContext|undefined=!contextTrailerId&&!contextBookingId&&vehicle&&contextVehicleId&&
    textPart(vehicle.brand)&&textPart(vehicle.model)?{
      make:textPart(vehicle.brand),model:textPart(vehicle.model),
      year:/^\d{4}$/.test(String(vehicle.year??''))?String(vehicle.year):'',
    }:undefined;

  const searchField=useRef<HTMLInputElement>(null);
  const [term, setTerm] = useState(article);
  const [debouncedTerm, setDebouncedTerm] = useState(article);
  const vinTyped=shopSearchContainsVin(term);
  const jargon=resolveTruckShopJargon(term);
  const clarification=jargon?.kind==='clarify'?jargon:null;
  const safeSearch=term===debouncedTerm&&!vinTyped&&!shopSearchContainsVin(debouncedTerm)&&!clarification&&resolveTruckShopJargon(debouncedTerm)?.kind!=='clarify';
  const chooseJargon=(query:string)=>{setTerm(query);setDebouncedTerm(query);setPage(0);searchField.current?.focus({preventScroll:true});};
  useEffect(() => { setTerm(article);setDebouncedTerm(article);setPage(0); }, [article]);
  const [pagination,setPagination]=useState({scope:contextSuffix,page:0});
  const page=pagination.scope===contextSuffix?pagination.page:0;
  const setPage=(next:number|((old:number)=>number))=>setPagination(old=>{
    const current=old.scope===contextSuffix?old.page:0;
    return {scope:contextSuffix,page:typeof next==='function'?next(current):next};
  });
  useEffect(()=>{setPagination(old=>old.scope===contextSuffix?old:{scope:contextSuffix,page:0});},[contextSuffix]);
  const assistant=!diagnosticActive&&!lab&&!params.has('article')&&(!scoped||vehicle)&&renderPartsAssistant?.(
    scoped?{...(garagePartVehicle??{make:'',model:'',year:''}),searchCatalog:(q:string)=>{
      clearFilters();chooseJargon(q);searchField.current?.scrollIntoView({block:'center'});
    }}:undefined,JSON.stringify([contextVehicleId,contextTrailerId,contextBookingId,garagePartVehicle]));
  const [offlineVersion, setOfflineVersion] = useState(0);
  const [offlineNote, setOfflineNote] = useState('');
  const { busy: syncing, run: runSync } = useAction();
  useEffect(() => {
    const t = setTimeout(() => { setDebouncedTerm(term); setPage(0); }, 280);
    return () => clearTimeout(t);
  }, [term]);
  const readyForSearch=!scoped||!!vehicle;
  const browsingResults=!diagnosticActive&&panel!=='catalog'&&(lab||cat!=='all'||!!debouncedTerm.trim()||technicalActive||inStock);
  // Inline details belong to the result selection, not just the product ID.
  const detailScope=JSON.stringify([contextSuffix,cat,debouncedTerm,page,technicalQuery,inStock,browsingResults,example]);
  const [details,setDetails]=useState<{scope:string;gallery:string|null;technical:string|null}>({scope:detailScope,gallery:null,technical:null});
  const galleryProduct=details.scope===detailScope?details.gallery:null;
  const expandedTechnical=details.scope===detailScope?details.technical:null;
  useEffect(()=>{
    setDetails(old=>old.scope===detailScope?old:{scope:detailScope,gallery:null,technical:null});
  },[detailScope]);
  const toggleDetail=(kind:'gallery'|'technical',id:string)=>setDetails(old=>{
    const current=old.scope===detailScope?old:{scope:detailScope,gallery:null,technical:null};
    return {...current,[kind]:current[kind]===id?null:id};
  });
  const search = useShopPrivateLoad<any>(() => c.data?.enabled && browsingResults && !example && safeSearch && readyForSearch
    ? get<any>(`/api/shop/search?q=${encodeURIComponent(debouncedTerm)}&category=${encodeURIComponent(cat)}&page=${page}&includeKits=1${targetQuery}&${technicalQuery}${inStock?'&inStock=1':''}`).then(result=>{
        if(scoped&&(result.fitmentVersion!==1||!Array.isArray(result.items)||result.items.some((p:any)=>p.fitConfirmed!==true)))
          throw new Error('Сервер не подтвердил применяемость. Список скрыт.');
        if(technicalActive&&result.technicalFilterVersion!==1)throw new Error('Сервер пока не поддерживает технические фильтры');
        if(inStock&&result.inStockOnly!==true)throw new Error('Не удалось проверить наличие. Снимите фильтр или повторите поиск.');
        return result;
      })
    : Promise.resolve({ items: [], total: 0, page: 0, limit: 24 }),
    [browsingResults,c.data?.enabled, cat, debouncedTerm, page, example,technicalQuery,inStock,safeSearch,contextSuffix,readyForSearch], (e) => e.type === 'shop');
  const remoteEnabled=!!search.data?.offersEnabled&&browsingResults&&safeSearch&&readyForSearch&&!lab;
  const pageRows:any[]=browsingResults&&safeSearch?search.data?.items??[]:[];
  const offerIds=pricedPage(pageRows,remoteEnabled).ids;
  const supply=useShopPrivateLoad<{offers:Array<{id:string;stock:string}>}>(()=>offerIds
    ?get('/api/shop/availability?ids='+encodeURIComponent(offerIds)+targetQuery)
    :Promise.resolve({offers:[]}),[offerIds,contextSuffix,cat,debouncedTerm,page]);
  const local = useLoad(() => safeSearch&&!liveOnly?searchOfflineParts(debouncedTerm, cat):Promise.resolve([]), [debouncedTerm, cat, offlineVersion,safeSearch,liveOnly]);
  const localRefs = useLoad(() => safeSearch&&!liveOnly?searchOfflineReferences(debouncedTerm, cat):Promise.resolve([]), [debouncedTerm, cat, offlineVersion,safeSearch,liveOnly]);
  if(example) return <main className="track-shop-home"><section className="card hi" aria-label="Учебный переход в магазин"><h1>Проверка поиска по артикулу</h1><p>Учебный артикул: <code>{article}</code></p><p>Это пример. Наличие и цена не запрашиваются.</p><a className="btn ghost small" href="#/techbase/master">Назад в ТехБазу</a></section></main>;
  const d = c.data;
  if (!d) return <main><Loading error={c.error} />
    {c.error && <button className="btn ghost small" onClick={c.reload}>Повторить загрузку каталога</button>}
  </main>;
  const count = Object.values(cart).reduce((a, b) => a + b, 0);
  const add = (id: string) => setCart({ ...cart, [id]: Math.min(99, (cart[id] ?? 0) + 1) });
  if (!d.enabled) return (
    <main className="track-shop-home shop-buyer journey">
      <a href="#/shop">← К разделам</a>
      <section className="card hi" aria-label="Статус магазина">
        <h1>{d.closedTitle || 'Каталог запчастей пока закрыт'}</h1>
        <span className="note">{d.closedText}</span>
        {article&&<p>Артикул из ТехБазы: <code>{article}</code></p>}
        <a className="linkrow" href={historyHref}><span><b>История покупок</b><small>{hasGarageContext ? contextTrailerId ? 'Покупки по этому прицепу' : 'Покупки по этой машине' : 'Просмотреть предыдущие заказы'}</small></span><span aria-hidden="true">›</span></a>
      </section>
      {contextualBanner}
      {assistant}
    </main>
  );
  if(diagnosticActive)return <DiagnosticReferenceScreen initial={term} category={cat} back={()=>setDiagnosticOpen(null)}/>;
  const groups = (d.categoryGroups ?? []) as { id: string; title: string; categories: string[] }[];
  const query=term.trim().toLowerCase().replace(/ё/g,'е');
  const suggestions=!lab&&query.length>=3&&!vinTyped&&!clarification
    ? Object.entries(d.categories as Record<string,string>).filter(([key,title])=>
        key!=='traksos'&&key!==cat&&matchSection(key,title,query)).slice(0,4)
    : [];
  const filtered=technicalActive||inStock||(!lab&&cat!=='all');
  const retainedFilters=[inStock?'В наличии':'',technical.voltage?'Напряжение: '+technical.voltage+' В':'',
    technical.contactCount?'Контактов: '+technical.contactCount:'',technical.connection?'Подключение: '+technicalConnections[technical.connection]:'',
    technical.side?'Сторона: '+technicalSides[technical.side]:''].filter(Boolean);
  const sections=groups.filter(g=>!groupId||sectionTerm||g.id===groupId).map(g=>({
    ...g,categories:g.categories.filter(k=>matchSection(k,d.categories[k]??k,sectionTerm))
  })).filter(g=>g.categories.length);
  const cartSuffix=lab?'?section=traksos':contextSuffix;
  const browse=!lab&&!term&&groups.length>0;
  const root=browse&&cat==='all'&&panel!=='catalog'&&!technicalActive&&!inStock;
  const returnToGroups=()=>{setGroupId('');selectCategory('all');chooseJargon('');searchField.current?.blur();};
  const openGroup=(id:string)=>{setSectionTerm('');setGroupId(id);setCat('all');setPanel('catalog');setTerm('');setDebouncedTerm('');setPage(0);};
  const topOfCatalog=()=>requestAnimationFrame(()=>window.scrollTo({top:0,behavior:'instant'}));
  const {visible:items,pending,uncertain}=pricedPage(pageRows,remoteEnabled,supply.data?.offers);
  // A supplier cross-reference alone is not vehicle fitment, including on an older server.
  const quotes:LivePart[]=safeSearch&&readyForSearch&&browsingResults&&(scoped?search.data?.oeMode:search.data?.archiveMode)
    ? (search.data.quotes??[]).filter((part:LivePart)=>!(contextVehicleId||contextualVehicle.data?.kind==='vehicle')||part.original===true):[];
  const reference=!liveOnly&&safeSearch&&browsingResults&&debouncedTerm.trim()
    ? readShopSuppliedReference(search.data,page) : null;
  const referenceSection=reference&&reference.category!=='traksos'&&
    (cat==='all'||cat===reference.category) ? d.categories?.[reference.category] : null;
  const catalogReference=reference&&typeof referenceSection==='string'&&referenceSection ? reference : null;
  const found=items.length+quotes.length+Number(!!catalogReference);
  const pageOutsideResults=!!(safeSearch&&search.data&&!search.data.supplierFailed&&page>0&&search.data.page===page&&
    Number.isInteger(search.data.limit)&&search.data.limit>0&&Number.isInteger(search.data.total)&&search.data.total>=0&&page*search.data.limit>=search.data.total);
  const checking=pending&&!supply.error;
  const retryPrices=!!offerIds&&(!!supply.error||uncertain);
  return (
    <main className="track-shop-home shop-buyer">
      <div className="shop-heading shop-title">
        <a href="#/shop">← К разделам</a>
        <a href={historyHref}>{hasGarageContext?'Покупки по технике':'Мои покупки'}</a>
      </div>
      {!lab&&<h1 className="shop-accessible-title">Магазин запчастей</h1>}
      {lab&&<section className="shop-ideas">
        <h1>Магазин и разработки TrakSOS</h1>
        <div className="journey-hero"><div><small>Идея устройства</small>
          <h2>Отключение массы с кнопки</h2>
          <p>Управление из кабины. Пока не продаётся.</p>
        </div><ShopArt kind="lab"/></div>
      </section>}
      <div className="shop-dock">
        <form className="shop-find" role="search" onSubmit={e=>{
          e.preventDefault();setPanel(null);setDebouncedTerm(term);setPage(0);searchField.current?.blur();
          if(!clarification&&!vinTyped)results.current?.scrollIntoView({block:'start'});
        }}>
          <button type="submit" aria-label="Показать результаты"><PartIcon kind="search"/></button>
          <input ref={searchField} type="search" aria-label="Поиск запчастей по названию или артикулу"
            placeholder="Название или артикул" enterKeyHint="search" value={term} onChange={e=>{setTerm(e.target.value);setPanel(null);}}/>
        </form>
        <button type="button" className="shop-basket" aria-label={`Корзина, товаров: ${count}`} onClick={()=>go('shop/cart'+cartSuffix)}>
          <PartIcon kind="cart"/><span>Корзина</span><b>{count}</b>
        </button>
      </div>
      {diagnosticAllowed&&<button type="button" className="btn ghost small" onClick={()=>{const token=getToken();if(me?.id&&token)setDiagnosticOpen({actor:me.id,token});}}>Проверить номер в справочнике диагностики</button>}
      <section className="shop-mast" aria-label="Покупатель и техника">
        <div className="shop-heading">
          <BuyerCard/>
          <div className="shop-links">
            {!lab&&!contextBookingId&&mode==='client'&&me&&<button className="btn ghost small" type="button"
              aria-expanded={choosing} onClick={()=>setChoosing(!choosing)}>
              {choosing?'Скрыть выбор':garageKey?'Сменить технику':'Выбрать технику'}
            </button>}
          </div>
        </div>
        {choosing&&!contextBookingId&&mode==='client'&&<GaragePicker article={article} selected={contextSuffix}/>}
        {contextualBanner}
        {d.note&&<span className="note">{d.note}</span>}
      </section>
      {scoped&&<button className="parts-back" type="button" onClick={()=>go('shop/parts')}>Показать запчасти для всей техники</button>}
      {vinTyped&&<p className="note" role="status">Для поиска по машине <a href="#/garage">выберите её в гараже</a>. VIN не отправляется как название детали.</p>}
      {suggestions.length>0&&<div className="row shop-suggest" aria-label="Подходящие разделы">
        {suggestions.map(([key,title])=><button type="button" className="chip" key={key}
          onClick={()=>{selectCategory(key);chooseJargon('');}}>В раздел «{title}» →</button>)}
      </div>}
      {clarification&&!vinTyped&&<section className="card stack" aria-label="Уточнение названия детали">
        <p role="status">{clarification.message}</p>
        <div className="row" style={{flexWrap:'wrap'}}>{clarification.choices.map(choice=>
          <button key={choice.query} type="button" className="btn ghost small" onClick={()=>chooseJargon(choice.query)}>{choice.label}</button>)}</div>
      </section>}
      {root&&<section className="parts-departments" aria-label="Разделы каталога">
        <h2>Каталог запчастей</h2>
        <div>{groups.map(group=><button type="button" key={group.id} aria-label={sectionLabels[group.id]??group.title}
          onClick={()=>{openGroup(group.id);topOfCatalog();}}>
          <span><strong>{sectionLabels[group.id]??group.title}</strong><small>{groupCopy[group.id]}</small></span>
          <CategoryArt item={group.id}/>
        </button>)}</div>
      </section>}
      {panel==='catalog'&&<section className="parts-browser" aria-label="Каталог запчастей">
        <button type="button" className="parts-back" onClick={()=>{
          if(retainedFilters.length&&groupId)openGroup('');else returnToGroups();
          topOfCatalog();
        }}>{retainedFilters.length?(groupId?'← Все разделы каталога':'← К результатам с фильтрами'):'← Каталог запчастей'}</button>
        <input ref={sectionSearchField} aria-label="Найти раздел" className="field" placeholder="Найти раздел или деталь" type="search"
          value={sectionTerm} onChange={e=>setSectionTerm(e.target.value)}/>
        {retainedFilters.length>0&&<section className="card stack" aria-label="Сохранённые фильтры">
          <span className="note" role="status">При выборе раздела действуют фильтры: {retainedFilters.join(' · ')}</span>
          <button type="button" className="btn ghost small" onClick={e=>{
            setTechnical(emptyTechnical());setInStock(false);setPage(0);
            if(e.detail===0)sectionSearchField.current?.focus({preventScroll:true});
          }}>Снять фильтры</button>
        </section>}
        {!sections.length&&<button className="btn small" onClick={()=>{selectCategory('all');chooseJargon(sectionTerm);}}>Искать среди товаров</button>}
        {sections.map(group=><div key={group.id}>
          <h2>{group.title}</h2>
          <div className="parts-grid">
            {group.categories.map(key=><button key={key} type="button" aria-label={d.categories[key]}
              onClick={()=>{setGroupId(group.id);selectCategory(key);topOfCatalog();}}>
              <CategoryArt item={key}/><strong>{d.categories[key]}</strong>
            </button>)}
          </div>
        </div>)}
      </section>}
      {!lab&&cat!=='all'&&panel!=='catalog'&&<section className="parts-types">
        <button className="parts-back" type="button" onClick={()=>{openGroup(groups.find(g=>g.categories.includes(cat))?.id??'');topOfCatalog();}}>← К узлам</button>
        <h2>{d.categories[cat]}</h2>
        {sectionTypes[cat]&&(!term?<div>{sectionTypes[cat].split('|').map(type=>
          <button type="button" key={type} onClick={()=>{setTerm(type);setDebouncedTerm(type);setPage(0);topOfCatalog();}}>
            {type}<span aria-hidden="true">›</span>
          </button>)}</div>:<button className="parts-back" type="button" onClick={()=>{setTerm('');setDebouncedTerm('');setPage(0);}}>Все типы деталей</button>)}
        {!term&&<button className="parts-show" type="button" onClick={()=>results.current?.scrollIntoView({block:'start'})}>Все товары раздела ↓</button>}
      </section>}
      {browsingResults&&<>
      <div className={lab?'shop-tools shop-tools-lab':'shop-tools'}>
        {!lab&&<button type="button" onClick={()=>{
          openGroup('');topOfCatalog();
        }}>Все разделы</button>}
        {!lab&&<button type="button" aria-expanded={panel==='filters'} onClick={()=>setPanel(panel==='filters'?null:'filters')}>Фильтры{technicalActive?' •':''}</button>}
        <button type="button" aria-pressed={inStock} onClick={()=>{setInStock(!inStock);setPage(0);}}>В наличии</button>
      </div>
      {panel==='filters'&&<section className="card">
        <b>Технические фильтры</b>
        <div className="grid2" style={{marginTop:8}}>
          <Field label="Напряжение"><select className="field" value={technical.voltage} onChange={e=>{setTechnical(x=>({...x,voltage:e.target.value}));setPage(0);}}><option value="">Любое</option>{[5,12,24,48].map(v=><option key={v} value={v}>{v} В</option>)}</select></Field>
          <Field label="Количество контактов"><select className="field" value={technical.contactCount} onChange={e=>{setTechnical(x=>({...x,contactCount:e.target.value}));setPage(0);}}><option value="">Любое</option>{[1,2,3,4,5,6,7,8,9,10,12,13,15,16,24,32].map(v=><option key={v} value={v}>{v}</option>)}</select></Field>
          <Field label="Подключение"><select className="field" value={technical.connection} onChange={e=>{setTechnical(x=>({...x,connection:e.target.value}));setPage(0);}}><option value="">Любое</option>{Object.entries(technicalConnections).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></Field>
          <Field label="Сторона"><select className="field" value={technical.side} onChange={e=>{setTechnical(x=>({...x,side:e.target.value}));setPage(0);}}><option value="">Любая</option>{Object.entries(technicalSides).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></Field>
        </div>
        <span className="note">Показываются только детали с указанными параметрами. Неизвестные характеристики, справочные и сохранённые офлайн позиции не считаются совпадениями.</span>
        {technicalActive&&<button className="btn ghost small" onClick={()=>{setTechnical(emptyTechnical());setPage(0);}}>Сбросить технические фильтры</button>}
        <button className="btn small" onClick={()=>setPanel(null)}>Показать товары</button>
      </section>}
      <div className="shop-heading shop-results" ref={results}>
        <strong role="status">{term!==debouncedTerm?'Ищем…':safeSearch&&search.data?
          (lab?'Устройства':cat==='all'?(catalogReference?'Результаты':'Товары'):d.categories[cat])+(checking?'':' · '+found):'Подбор деталей'}</strong>
        {(term||filtered)&&<button className="btn ghost small" onClick={()=>{clearFilters();chooseJargon('');}}>Сбросить поиск</button>}
      </div>
      {technical.contactCount&&safeSearch&&search.data&&found>0&&<span className="note">Число контактов не определяет тип разъёма. Уточните подключение и комплектность в характеристиках каждой детали.</span>}
      {browsingResults&&safeSearch&&readyForSearch&&!search.data&&!search.error&&<div className="card" role="status">
        <strong>{scoped?'Ищем оригиналы и аналоги для вашей техники…':'Ищем детали…'}</strong>
        <progress style={{width:'100%',accentColor:'#ef6728'}} aria-label="Подбор предложений"/>
      </div>}
      {search.data?.supplierFailed&&<div className="card" role="status">
        <span>Не все цены удалось получить.</span>
        <button className="btn ghost small" type="button" onClick={search.reload}>Повторить запрос</button>
      </div>}
      {checking&&<div className="card" role="status"><strong>Проверяем цены и наличие…</strong><progress style={{width:'100%',accentColor:'#ef6728'}} aria-label="Проверка цен"/></div>}
      {retryPrices&&<div className="card" role="status">
        <span>{items.length?'Часть цен не удалось проверить.':'Не удалось проверить цены. Попробуйте ещё раз.'}</span>
        <button type="button" className="btn ghost small" onClick={supply.reload}>Повторить проверку</button>
      </div>}
      {!readyForSearch?<p className="note" role="status">Общая выдача скрыта, пока не проверена карточка.</p>:!safeSearch?null:!liveOnly && !search.data && search.error && navigator.onLine===false && ((local.data?.length ?? 0) + (localRefs.data?.length ?? 0)) > 0 ? (
        <div className="stack">
          <span className="note">Офлайн-справочник. Показываем сохранённые названия и артикулы без цен и наличия. Для заказа нужен интернет.</span>
          {(local.data ?? []).map((p) => <div key={p.id} className="card" style={{ padding: 12 }}>
            <b>{p.name}</b>
            <span className="note">{[p.brand, p.article].filter(Boolean).join(' · ')}</span>
          </div>)}
          {(localRefs.data ?? []).map((p) => <div key={p.id} className="card" style={{ padding: 12 }}>
            <b>{p.name}</b>
            <span className="note">{[p.brand, p.article].filter(Boolean).join(' · ')}</span>
            <span className="pill" style={{ alignSelf: 'flex-start' }}>Справочник · цена уточняется</span>
          </div>)}
        </div>
      ) : !search.data ? <><Loading error={search.error} />
        {search.error&&<button className="btn ghost small" onClick={search.reload}>Повторить поиск</button>}</> : !found ? checking||retryPrices||search.data.supplierFailed?null: (
        <div className="empty">{pageOutsideResults?'Эта страница больше недоступна. Вернитесь к началу результатов.':search.data.total>search.data.limit?'На этой странице предложений с ценой нет. Проверьте соседнюю страницу.':scoped?(search.data.total?'Для этой техники предложений с подтверждённой ценой пока нет.':'Для этой техники пока нет подтверждённых совпадений по запросу.'):'По запросу нет предложений с подтверждённой ценой.'}
          {filtered?<button className="btn small" onClick={e=>{clearFilters();if(e.detail===0)searchField.current?.focus({preventScroll:true});}}>Искать без фильтров</button>
            :term&&<p>Попробуйте одно слово, например «фонарь», или введите номер детали.</p>}
        </div>
      ) : (
        <div className="shop-products">
          {quotes.filter(x=>x.original).map(p=><LivePartCard key={JSON.stringify([p.category,p.brand,p.article])} part={p} scoped={scoped}/>)}
          {items.map((p: any) => {
            const availability=cartLineAvailability(p,Math.max(1,cart[p.id]??0));
            const detailLabel=[p.name,p.brand,p.article].filter(Boolean).join(' · ');
            return (<article key={p.id} className="card shop-result">
              <div className="shop-identity">
                <button className="journey-zoom" type="button" aria-label={'Посмотреть фото · '+p.name}
                  aria-expanded={galleryProduct===p.id} onClick={()=>toggleDetail('gallery',p.id)}>
                  <CatalogThumb product={p}/>
                </button>
                <div>
                  {p.isKit&&<div className="note">Готовый набор</div>}
                  <b>{p.name}</b>
                  {scoped&&<div className="shop-fit-ok">✓ {p.oeKind==='original'?'Оригинал для вашей техники':p.oeKind==='cross'?'Подтверждённый аналог':'Подходит выбранной технике'}</div>}
                  <div className="note">{[p.brand,p.article].filter(Boolean).join(' · ')}</div>
                  {(p.spec||p.isKit&&p.description)&&<div className="note">{p.spec||p.description}</div>}
                </div>
              </div>
              <div className="shop-info">
                <button type="button" aria-label={'Фотографии детали: '+detailLabel} aria-expanded={galleryProduct===p.id}
                  onClick={()=>toggleDetail('gallery',p.id)}>Фото</button>
                <button type="button" aria-label={'Характеристики и комплектность: '+detailLabel} aria-expanded={expandedTechnical===p.id}
                  onClick={()=>toggleDetail('technical',p.id)}>Характеристики</button>
              </div>
              {galleryProduct===p.id&&<>
                {p.hasPhoto&&<div className="journey-large"><CatalogThumb product={p}/></div>}
                <ProductGallery key={p.id} productId={p.id}/>
                {!p.hasPhoto&&!p.galleryId&&p.article&&!shopSearchContainsVin(p.article)&&
                  <div className="stack">
                    <span className="note">Фото в интернете не проверены. Сверьте бренд, маркировку и крепления.</span>
                    <a target="_blank" rel="noopener noreferrer" href={'https://yandex.ru/images/search?text='+encodeURIComponent([p.brand,p.article].filter(Boolean).join(' '))}>Искать по артикулу в Яндекс Картинках ↗</a>
                    <a target="_blank" rel="noopener noreferrer" href={'https://yandex.ru/search/?text='+encodeURIComponent('site:euroauto.ru '+[p.brand,p.article].filter(Boolean).join(' '))}>Искать на ЕвроАвто через Яндекс ↗</a>
                  </div>}
              </>}
              {expandedTechnical===p.id&&<ProductTechnicalDetails id={p.id} open/>}
              {offerIds&&!p.inStock&&<OfferHint state={supply.data?.offers.find(x=>x.id===p.id)?.stock} failed={!!supply.error} loading={!supply.data&&!supply.error}/>}
              <div className="shop-heading shop-buy">
                <div>
                  <strong>{rub(p.price)}</strong>
                  <div className={availability==='в наличии'?'shop-ready':'note'}>{p.inStock?(availability==='в наличии'?'В наличии':availability):p.leadDays?`Под заказ · от ${p.leadDays} дн.`:'Под заказ'}</div>
                </div>
                {!cart[p.id]?<button className="btn small" aria-label={`Добавить: ${p.name}`} onClick={()=>add(p.id)}>В корзину</button>:
                  <div className="shop-step">
                    <button aria-label={`Уменьшить: ${p.name}`} onClick={()=>setCart({...cart,[p.id]:cart[p.id]-1})}>−</button>
                    <b aria-live="polite">{cart[p.id]}</b>
                    <button aria-label={`Добавить: ${p.name}`} disabled={cart[p.id]>=99} onClick={()=>add(p.id)}>+</button>
                  </div>}
              </div>
            </article>);
          })}
          {quotes.filter(x=>!x.original).map(p=><LivePartCard key={JSON.stringify([p.category,p.brand,p.article])} part={p} scoped={scoped}/>)}
          {catalogReference&&<article className="card shop-result shop-supplied-reference" aria-label="Справочная карточка">
            <style>{`
              @media (min-width: 900px) {
                .app[class*="role-"] .desktop-content main.shop-buyer .shop-supplied-reference,
                .app[class*="role-"] .desktop-content main.shop-buyer .shop-supplied-reference > b {
                  color: var(--owner20-white) !important;
                }
                .app[class*="role-"] .desktop-content main.shop-buyer .shop-supplied-reference > .note {
                  color: var(--owner20-muted) !important;
                }
              }
            `}</style>
            <span className="note">Справочная карточка</span>
            <b>{catalogReference.name}</b>
            <span>{catalogReference.brand} · {catalogReference.article}</span>
            <span className="note">Раздел «{referenceSection}»</span>
            <div className="note">Цена и наличие не подтверждены<br/>Применяемость к вашей машине не подтверждена</div>
          </article>}
        </div>
      )}
      {safeSearch && readyForSearch && (page>0||!!search.data&&search.data.total > search.data.limit) && (
        <div className="between">
          <button className="btn ghost small" disabled={page === 0} onClick={()=>{setPage(n=>pageOutsideResults?0:Math.max(0,n-1));results.current?.scrollIntoView();}}>{pageOutsideResults?'К первой странице':'Назад'}</button>
          <span className="note">{pageOutsideResults?'Страница больше недоступна':search.data?`Страница ${page+1} из ${Math.ceil(search.data.total/search.data.limit)}`:search.error?`Страница ${page+1} · не удалось загрузить`:`Страница ${page+1} · загружается…`}</span>
          <button className="btn ghost small" disabled={!search.data||(page + 1) * search.data.limit >= search.data.total}
            onClick={()=>{setPage(n=>n+1);results.current?.scrollIntoView();}}>Дальше</button>
        </div>
      )}
      </>}
      {count > 0 && <button className="btn" onClick={() => go('shop/cart' + cartSuffix)}>Корзина · {count} шт.</button>}
      {assistant}
      {!lab&&!scoped&&<div className="row" style={{ alignItems: 'center', gap: 8 }}>
        <button className="btn ghost small" disabled={syncing} onClick={async () => {
          const result = await runSync(async () => {
            setOfflineNote('');
            return syncShopOfflineIndexes(syncOfflineParts, syncOfflineReferences);
          }, null);
          if (typeof result === 'string') {
            setOfflineVersion((n) => n + 1);
            setOfflineNote(result);
          }
        }}>{syncing ? 'Сохраняем…' : 'Сохранить справочник для слабого интернета'}</button>
      </div>}
      {!scoped&&offlineNote && <span className="note" role="status">{offlineNote}</span>}
      <a className="linkrow" href={historyHref}><span><b>{hasGarageContext?'Покупки по технике':'Мои покупки'}</b><small>{hasGarageContext?contextTrailerId?'Покупки по этому прицепу':'Покупки по этой машине':'Повторить заказ или подобрать аналоги'}</small></span><span aria-hidden="true">›</span></a>
    </main>
  );
}

/** Receipt code is shown only to the authenticated buyer, never to couriers.
 * Verification by the courier does NOT complete the shop order: buyer approval
 * is a separate action, with an explicit acknowledgement of actual receipt.
 */
function CustomerCourierReceipt({orderId,reload}:{orderId:string;reload:()=>void}){
  const [open,setOpen]=useState(false);
  const [code,setCode]=useState<any>(null);
  const [error,setError]=useState('');
  const [agree,setAgree]=useState(false);
  const [checking,setChecking]=useState(false);
  const {busy,run}=useAction();
  const revision=useRef(0),confirming=useRef(false),mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;revision.current++;};},[orderId]);
  const current=(request:{revision:number;token:string|null})=>mounted.current&&receiptReadCurrent(request,{revision:revision.current,token:getToken()});
  const clear=()=>{revision.current++;setCode(null);setAgree(false);setError('');setChecking(false);};
  const refresh=async()=>{
    const request={revision:++revision.current,token:getToken()};
    setCode(null);setAgree(false);setError('');setChecking(true);
    try{
      const x=await get('/api/shop/orders/'+encodeURIComponent(orderId)+'/receipt-code');
      if(current(request))setCode(x);
    }catch(e){if(current(request))setError(e instanceof Error?e.message:'Код пока недоступен');}
    finally{if(current(request))setChecking(false);}
  };
  return <section className="courier-customer-proof" aria-label="Подтверждение вручения заказа">
    <button type="button" className="btn ghost small" disabled={busy||checking} aria-expanded={open} onClick={async()=>{
      if(open){clear();setOpen(false);return;}setOpen(true);await refresh();
    }}>{open?'Скрыть код вручения':'Код вручения и подтверждение получения'}</button>
    {open&&<>
      <p className="note">Покажите код курьеру только после прибытия. Не подтверждайте получение заранее.</p>
      {checking&&<p role="status" className="note">Проверяем актуальный статус вручения…</p>}
      {error&&<p role="alert" className="note">{error}</p>}
      {code&&!checking&&!error&&<div className="courier-customer-code">
        <small>Ваш код (6 цифр)</small><strong>{code.code}</strong>
        <span>Курьер проверяет его на своём устройстве.</span>
      </div>}
      {code?.verified&&!checking&&!error ? <>
        <label className="agree"><input type="checkbox" checked={agree} disabled={busy}
          onChange={e=>setAgree(e.target.checked)}/>
          <span>Я лично получил(а) все указанные в заказе запчасти.</span></label>
        <button type="button" className="btn" disabled={!agree||busy||checking}
          onClick={async()=>{
            if(confirming.current||!agree||!code?.verified||checking||error)return;
            confirming.current=true;
            const request={revision:++revision.current,token:getToken()};
            setChecking(true);setCode(null);setAgree(false);
            try{
              const verified=await get('/api/shop/orders/'+encodeURIComponent(orderId)+'/receipt-code');
              if(!current(request))return;
              if(!verified?.verified||verified.shopOrderId!==orderId||verified.code!==code.code||verified.expiresAt!==code.expiresAt){
                setCode(null);setError('Статус или код изменился. Проверьте вручение снова.');return;
              }
              const result=await run(()=>post('/api/shop/orders/'+encodeURIComponent(orderId)+'/confirm-received'),
                'Получение заказа подтверждено');
              if(!current(request))return;
              if(result){clear();setOpen(false);reload();}
              else {setError('Получение не подтверждено ответом. Проверьте историю заказа перед повтором.');reload();}
            }catch(e){if(current(request))setError(e instanceof Error?e.message:'Не удалось проверить вручение');}
            finally{confirming.current=false;if(current(request))setChecking(false);}
          }}>Подтвердить фактическое получение</button>
      </> : <button type="button" className="btn ghost small" disabled={busy||checking}
        onClick={refresh}>Проверить статус вручения</button>}
      <p className="note">После проверки кода заказ не закрывается автоматически — последнее решение за получателем.</p>
    </>}
  </section>;
}

function BuyerPhotoList({items,reload}:{items:BuyerPhoto[];reload:()=>void}){
 const {busy,run}=useAction();
 const [error,setError]=useState('');
 const lock=useRef(false);
 async function withdraw(id:string){
  if(lock.current||!getToken()||!confirm('Отозвать разрешение и удалить снимок из галереи?'))return;
  lock.current=true;const epoch=getSessionEpoch();setError('');
  try{
   const r=await run(()=>post<{withdrawn:boolean}>('/api/shop/photo-submissions/'+encodeURIComponent(id)+'/withdraw'),null);
   if(getSessionEpoch()!==epoch)return;
   if(!r?.withdrawn)setError('Отзыв не подтверждён. Обновите список перед повтором.');
   reload();
  }finally{lock.current=false;}
 }
 return <div className="stack">{items.map(x=><div key={x.id} className="card stack" style={{padding:8}}>
  <span>{galleryAngles[x.angle]} · {buyerPhotoState[x.state]}</span>
  <span className="note">{fmtTime(x.createdAt)}</span>
  {x.state==='accepted'&&<small className="note">Одобрение не означает, что снимок сейчас опубликован.</small>}
  {x.state!=='withdrawn'&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>withdraw(x.id)}>Отозвать разрешение</button>}
 </div>)}{error&&<div className="banner warn" role="alert">{error}</div>}</div>;
}
function BuyerPhotoUpload({orderId,productId}:{orderId:string;productId:string}){
 const path=buyerPhotoUploadPath(orderId,productId);
 const data=useShopPrivateLoad<{items:BuyerPhoto[];rewardEnabled:boolean}>(()=>get(path),[orderId,productId]);
 const consent=useShopPrivateLoad<BuyerPhotoConsent>(()=>get('/api/shop/photo-submission-consent'),[]);
 const {busy,run}=useAction();
 const [angle,setAngle]=useState<GalleryAngle>('front'),[image,setImage]=useState(''),[preparing,setPreparing]=useState(false),[error,setError]=useState('');
 const [own,setOwn]=useState(false),[publish,setPublish]=useState(false),[privacy,setPrivacy]=useState(false);
 const mounted=useRef(false),lock=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{setOwn(false);setPublish(false);setPrivacy(false);},[consent.data?.version,consent.data?.text,image]);
 const current=(epoch:number)=>mounted.current&&getSessionEpoch()===epoch;
 const allowed=!!data.data&&data.data.rewardEnabled===false&&buyerPhotoAllowed(consent.data,image,angle,[own,publish,privacy],data.data.items.length);
 async function submit(){
  if(!allowed||lock.current||!getToken())return;
  lock.current=true;const epoch=getSessionEpoch();setError('');
  try{
   const result=await run(()=>post<{item:BuyerPhoto;rewardEnabled:boolean}>(path,{angle,imageDataUrl:image,consentVersion:consent.data!.version,ownPhoto:true,consentToPublish:true,noPersonalData:true}),null);
   if(!current(epoch))return;
   if(result?.item?.id&&result.item.state==='pending'){setImage('');setOwn(false);setPublish(false);setPrivacy(false);}
   else setError('Отправка не подтверждена. Проверьте список перед повтором.');
   data.reload();
  }finally{lock.current=false;}
 }
 if(!data.data)return <div className="stack"><Loading error={data.error}/>{data.error&&<button className="btn ghost small" onClick={data.reload}>Повторить проверку покупки</button>}</div>;
 return <div className="card stack journey-upload">
  <div className="journey-hero"><b>Фото купленной детали · {data.data.items.length}/3</b><ShopArt kind="camera"/></div>
  <span className="note">Добровольно. Помогите другим покупателям сравнить деталь, разъём и маркировку. Вознаграждение пока не предусмотрено.</span>
  <BuyerPhotoList items={data.data.items} reload={data.reload}/>
  {data.data.items.length<3&&<>
   {!consent.data?<><Loading error={consent.error}/>{consent.error&&<button className="btn ghost small" onClick={consent.reload}>Загрузить условия</button>}</>:<>
    <Field label="Ракурс"><select className="field" disabled={busy||preparing} value={angle} onChange={e=>setAngle(e.target.value as GalleryAngle)}>{Object.entries(galleryAngles).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></Field>
    <label className="journey-file"><span>{image?'Выбрать другое фото':'Выбрать фотографию'}</span><input aria-label="Выбрать фотографию" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||preparing} onChange={async e=>{
     const input=e.currentTarget,file=input.files?.[0];if(!file)return;
     const epoch=getSessionEpoch();setImage('');setPreparing(true);setError('');setOwn(false);setPublish(false);setPrivacy(false);
     try{const photo=await prepareGalleryImage(file);if(current(epoch))setImage(photo);}
     catch(e){if(current(epoch))setError(e instanceof Error?e.message:'Не удалось обработать фото');}
     finally{input.value='';if(current(epoch))setPreparing(false);}
    }}/></label>
    {preparing&&<span className="note">Подготавливаем фото…</span>}
    {image&&<img src={image} alt="Ваш снимок детали" style={{maxHeight:240,width:'100%',objectFit:'contain'}}/>}
    <p className="note">{consent.data.text}</p>
    <label className="agree"><input type="checkbox" checked={own} disabled={busy||!image} onChange={e=>setOwn(e.target.checked)}/><span>Это моя фотография купленной детали</span></label>
    <label className="agree"><input type="checkbox" checked={privacy} disabled={busy||!image} onChange={e=>setPrivacy(e.target.checked)}/><span>На снимке нет персональных данных или чужих материалов</span></label>
    <label className="agree"><input type="checkbox" checked={publish} disabled={busy||!image} onChange={e=>setPublish(e.target.checked)}/><span>Добровольно согласен на обработку и публикацию по условиям выше</span></label>
    <button className="btn small" disabled={busy||preparing||!allowed} onClick={submit}>Отправить на проверку</button>
   </>}
  </>}
  {error&&<div className="banner warn" role="alert">{error}</div>}
 </div>;
}
function MyBuyerPhotos(){
 const [open,setOpen]=useState(false),[cursors,setCursors]=useState<(string|null)[]>([null]);
 const after=cursors[cursors.length-1];
 const data=useShopPrivateLoad<{items:BuyerPhoto[];next:string|null}>(()=>open?get('/api/shop/photo-submissions/mine'+(after?'?after='+encodeURIComponent(after):'')):Promise.resolve({items:[],next:null}),[open,after]);
 return <section className="stack journey-photos"><button type="button" aria-expanded={open} onClick={()=>setOpen(x=>!x)}><ShopArt kind="camera"/>Мои отправленные фотографии<span aria-hidden="true">{open?'−':'+'}</span></button>
 {open&&<><span className="note">Здесь можно отозвать разрешение даже после смены техники или автопарка.</span>
 {!data.data?<><Loading error={data.error}/>{data.error&&<button className="btn ghost small" onClick={data.reload}>Обновить</button>}</>:<>
 {!data.data.items.length&&<span className="note">На этой странице снимков нет.</span>}
 <BuyerPhotoList items={data.data.items} reload={data.reload}/>
 <div className="row"><button className="btn ghost small" disabled={cursors.length===1} onClick={()=>setCursors(x=>x.slice(0,-1))}>Назад</button><button className="btn ghost small" disabled={!data.data.next} onClick={()=>{const next=data.data?.next;if(next)setCursors(x=>[...x,next]);}}>Дальше</button></div>
 </>}</>}</section>;
}
// The order's opaque asset is the sole source of repeat context. A deleted
// asset snapshot, malformed/ambiguous ID or mismatched filtered history must
// not downgrade an exact repeat to unrestricted checkout.
const historyAssetId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function historyOrderAssetSuffix(o:any,historyAsset?:string):string|null{
  const vehicleId=o.vehicleId??null,trailerId=o.garageTrailerId??null;
  if((vehicleId!==null&&trailerId!==null)||
    (vehicleId===null&&o.vehicle!=null)||(trailerId===null&&o.trailer!=null)||
    [vehicleId,trailerId].some(id=>id!==null&&(typeof id!=='string'||!historyAssetId.test(id))))return null;
  const params=new URLSearchParams();
  if(vehicleId!==null)params.set('vehicleId',vehicleId);
  if(trailerId!==null)params.set('trailerId',trailerId);
  const suffix=partsContextSuffix(params);
  if(historyAsset!==undefined){
    const expected=new URLSearchParams();
    if(historyAsset.startsWith('trailer-'))expected.set('trailerId',historyAsset.slice(8));
    else expected.set('vehicleId',historyAsset);
    if(!suffix||suffix!==partsContextSuffix(expected))return null;
  }
  return suffix;
}
function MyShopOrders({ orders, reload, canOrder, historyAsset }: { orders: any[]; reload: () => void; canOrder: boolean; historyAsset?:string }) {
  const [cart, setCart] = useCart();
  const [openAnalog, setOpenAnalog] = useState<HistoryAnalogSelection>(null);
  useEffect(() => { if (!canOrder) setOpenAnalog(null); }, [canOrder]);
  const [photoLine,setPhotoLine]=useState<string|null>(null);
  const addItem = (id: string, qty = 1) => setCart({ ...cart, [id]: Math.min(99, (cart[id] ?? 0) + qty) });
  return (
    <div className="stack">
      {orders.map((o) => {
        const scope=historyOrderAssetSuffix(o,historyAsset);
        const reuse=canOpenHistoryAnalog(canOrder,o.status)&&scope!==null;
        return (
        <div key={o.id} className="card journey-order">
          <div className="between"><b>Заказ №{o.number} · {rub(o.total)}</b><span className={`pill ${STATUS_TONE[o.status]}`}>{o.statusName}</span></div>
          <span className="note">{fmtTime(o.createdAt)} · {DELIVERY[o.delivery]}{o.address ? `: ${o.address}` : ''}</span>
          <span className="note">Указанные цены сохранены при оформлении заказа. Они не подтверждают оплату или текущую цену.</span>
          {o.vehicle && <span className="note">Для: {[o.vehicle.brand, o.vehicle.model, o.vehicle.plate].filter(Boolean).join(' ')}</span>}
          {o.trailer&&<span className="note">Для прицепа: {[o.trailer.brand,o.trailer.model,o.trailer.plate].filter(Boolean).join(' ')}</span>}
          {canOpenHistoryAnalog(canOrder,o.status)&&scope===null&&<span className="note" role="status">Техника исходного заказа не подтверждена. Повторить подбор можно из карточки техники.</span>}
          {o.items.map((i: any) => <div key={i.productId} className="stack journey-line">
            <div className="journey-line-title"><strong>{i.name}</strong><b>× {i.qty}</b></div>
            <span className="note">{[i.brand,i.article].filter(Boolean).join(' · ')}</span>
            {Number.isSafeInteger(i.price)&&i.price>=0?<span className="note">Цена в заказе: {rub(i.price)} за шт.{Number.isSafeInteger(i.qty)&&i.qty>0&&Number.isSafeInteger(i.price*i.qty)?' · Сумма строки: '+rub(i.price*i.qty):''}</span>:<span className="note">Цена в заказе не указана.</span>}
            {reuse && <div className="journey-repeat">
              <button className="btn ghost small" onClick={() => { addItem(i.productId, i.qty); go('shop/cart'+scope); }}>Повторить</button>
              <button className="btn ghost small" aria-expanded={isHistoryAnalogOpen(openAnalog, o.id, i.productId)} onClick={() => setOpenAnalog(previous => toggleHistoryAnalog(previous, o.id, i.productId))}>Найти аналоги</button>
            </div>}
            {reuse && isHistoryAnalogOpen(openAnalog, o.id, i.productId) && <HistoryAnalogs key={o.id} productId={i.productId} add={id=>{addItem(id);if(scope)go('shop/cart'+scope);}} />}
            {o.status==='done'&&i.article&&i.brand&&<button type="button" className="btn ghost small" aria-expanded={photoLine===o.id+':'+i.productId} onClick={()=>setPhotoLine(x=>x===o.id+':'+i.productId?null:o.id+':'+i.productId)}>Добавить фотографии товара</button>}
            {o.status==='done'&&photoLine===o.id+':'+i.productId&&<BuyerPhotoUpload key={photoLine} orderId={o.id} productId={i.productId}/>}
          </div>)}
          {o.adminNote && <span>{o.adminNote}</span>}
          {o.delivery==='delivery' && o.canConfirmCourierReceipt &&
            ['arrived','code_verified'].includes(o.courierStatus) && o.status==='shipped' &&
            <CustomerCourierReceipt orderId={o.id} reload={reload}/>}
          {o.canConfirmCourierReceipt && !['arrived','code_verified','received','cancelled'].includes(o.courierStatus) &&
            <span className="note">Код вручения станет доступен, когда курьер отметит «На месте».</span>}
          {o.courierStatus && !o.canConfirmCourierReceipt && o.status!=='done' && o.status!=='cancelled' &&
            <span className="note">Код вручения доступен только пользователю, который оформил заказ.</span>}
          {o.status==='done'&&o.delivery==='delivery'&&<details className="stack">
            <summary><b>Детали получения</b></summary>
            {confirmedCourierReceipt(o)?<p className="note">Получение подтверждено покупателем · {fmtTime(confirmedCourierReceipt(o)!)}</p>:
              <p className="note">Заказ завершён. Отдельная запись подтверждения вручения недоступна.</p>}
            <p className="note">Статус вручения не подтверждает оплату и не заменяет платёжный документ.</p>
          </details>}
          {o.cancelReason && <span className="note">Отменён: {o.cancelReason}</span>}
          {o.status==='cancelled'?<div className="stack">
            <p className="note" role="status">Отмена заказа не подтверждает возврат денег. Если заказ был оплачен, уточните возврат в поддержке.</p>
            <a className="btn ghost small" href="#/support">Открыть поддержку</a>
          </div>:<ShopCancellationControl key={o.id} orderId={o.id} capability={o.cancelAction} reload={reload} />}
        </div>
      );})}
    </div>
  );
}

function HistoryAnalogs({ productId, add }: { productId: string; add: (id: string) => void }) {
  const a = useShopPrivateLoad<any>(() => get(`/api/shop/products/${productId}/analogs`), [productId]);
  if (!a.data) return <div className="stack">
    <Loading error={a.error} />
    {a.error && <button className="btn ghost small" onClick={a.reload}>Повторить проверку аналогов</button>}
  </div>;
  if (!a.data.enabled) return <span className="note">Каталог аналогов пока в разработке.</span>;
  if (!a.data.items.length) return <span className="note">Подтверждённых аналогов пока нет — нельзя рекомендовать замену наугад.</span>;
  return <div className="stack">
    <span className="note">Внимание: взаимозаменяемость артикула не гарантирует применяемость к конкретной машине. Проверьте VIN и агрегат.</span>
    {a.data.items.map((p: any) => <div key={p.id} className="card journey-analog">
      <div className="shop-identity"><CatalogThumb product={p}/><b>{p.name}</b></div>
      <span className="note">{[p.brand, p.article].filter(Boolean).join(' · ')}</span>
      <div className="between"><b>{rub(p.price)}</b><button className="btn small" onClick={() => add(p.id)}>В корзину</button></div>
    </div>)}
  </div>;
}

/** Purchase history is loaded only when the customer opens this page, never for all fleet vehicles. */
export function ShopHistory({ vehicleId }: { vehicleId?: string }) {
  const {me}=useMe();
  const [page, setPage] = useState(()=>shopHistoryPage(location.hash));
  const titleRef=useRef<HTMLHeadingElement>(null),focusPage=useRef(false);
  const pageScope=useRef((me?.id??'guest')+':'+(vehicleId??''));
  const changePage=(next:number)=>{
    const bounded=Math.min(1000,Math.max(0,next));
    if(bounded===page)return;
    focusPage.current=true;setPage(bounded);go(shopHistoryRoute(vehicleId,bounded));
  };
  useEffect(()=>{
    const sync=()=>{if(location.hash.split('?')[0]==='#/'+shopHistoryRoute(vehicleId,0))setPage(shopHistoryPage(location.hash));};
    window.addEventListener('hashchange',sync);return()=>window.removeEventListener('hashchange',sync);
  },[vehicleId]);
  const c = useShopPrivateLoad(() => get('/api/shop?light=1'), []);
  const trailerId=vehicleId?.startsWith('trailer-')?vehicleId.slice(8):null;
  const vehicleContext=useShopPrivateLoad<{vehicle:any}>(async()=>({vehicle:!vehicleId?null:trailerId
    ? (await get('/api/me/mini-trailers')).items?.find((t:any)=>t.id===trailerId)??null
    : (await get<any[]>('/api/vehicles')).find(v=>v.id===vehicleId)??null}),[vehicleId]);
  const vehicle=vehicleContext.data?.vehicle;
  const label=[vehicle?.brand,vehicle?.model,vehicle?.year].filter(Boolean).join(' ');
  const history = useShopPrivateLoad(() => get(`/api/shop/history?page=${page}${vehicleId ? (vehicleId.startsWith('trailer-')?'&trailerId='+encodeURIComponent(vehicleId.slice(8)):'&vehicleId='+encodeURIComponent(vehicleId)) : ''}`),
    [page, vehicleId], (e) => e.type === 'shop');
  useEffect(()=>{
    const scope=(me?.id??'guest')+':'+(vehicleId??'');
    if(scope!==pageScope.current){pageScope.current=scope;setPage(shopHistoryPage(location.hash));focusPage.current=false;}
  },[vehicleId,me?.id]);
  useEffect(()=>{if(focusPage.current&&(history.data||history.error)){focusPage.current=false;titleRef.current?.focus();}},[history.data,history.error]);
  return <main className="shop-buyer journey">
    {vehicleId ? <a className="note" href={'#/garage/'+encodeURIComponent(vehicleId)}>← К моей технике</a> : <Back to="shop" label="Магазин" />}
    <div className="journey-hero"><h1 ref={titleRef} tabIndex={-1}>История покупок</h1><ShopArt kind="history"/></div>
    <MyBuyerPhotos key={(me?.id??'guest')+':'+getSessionEpoch()}/>
    {vehicleId && <>
      <div className="note" role="status">Техника: {vehicleContext.error?'не удалось проверить данные':!vehicleContext.data?'проверяем…':label||'недоступна'}</div>
      {vehicleContext.error && <button type="button" className="btn ghost small" onClick={vehicleContext.reload}>Повторить проверку техники</button>}
    </>}
    {!history.data ? <div className="stack">
      <Loading error={history.error} />
      {history.error && <button className="btn ghost small" onClick={history.reload}>
        Повторить загрузку истории</button>}
    </div> : <>
      {history.data.items.length === 0 ? <div className="empty">{page>0?'На этой странице покупок больше нет. Вернитесь назад.':vehicleId ? 'Покупок по выбранной технике пока нет' : 'Покупок пока нет'}</div> :
        <MyShopOrders key={JSON.stringify([me?.id, vehicleId, page])} orders={history.data.items} reload={history.reload} canOrder={!!c.data?.enabled} historyAsset={vehicleId} />}
    </>}
    {(page > 0 || history.data?.hasMore) && <div className="between">
      <button className="btn ghost small" disabled={page === 0} onClick={() => changePage(page-1)}>Назад</button>
      <span className="note">Страница {page + 1}</span>
      <button className="btn ghost small" disabled={!history.data?.hasMore||page>=1000} onClick={() => changePage(page+1)}>Дальше</button>
    </div>}
  </main>;
}

/** Exact private order opened from a native notification, not a vehicle ID. */
export function ShopNoticeOrder({orderId}:{orderId:string}){
  const c=useShopPrivateLoad<any>(()=>get('/api/shop?light=1'),[]);
  const order=useShopPrivateLoad<any>(()=>get('/api/shop/orders/'+encodeURIComponent(orderId)),[orderId],e=>e.type==='shop');
  return <main className="stack shop-buyer journey">
    <Back to="shop/history" label="История покупок"/>
    <div className="journey-hero"><h1>Заказ запчастей из уведомления</h1><ShopArt kind="history"/></div>
    {!order.data?<><Loading error={order.error}/>{order.error&&<button type="button" className="btn ghost small" onClick={order.reload}>Повторить загрузку заказа</button>}</>:
      <MyShopOrders key={orderId} orders={[order.data]} reload={order.reload} canOrder={!!c.data?.enabled}/>}
  </main>;
}

// The row's inStock value means some local stock, not enough for this cart
// quantity. A missing/contradictory count is not supplier confirmation.
function cartLineAvailability(p:{stock?:unknown;inStock?:unknown},qty:number):string{
  const stock=p.stock;
  if(typeof stock!=='number'||!Number.isSafeInteger(stock)||stock<0||
     !Number.isSafeInteger(qty)||qty<1||p.inStock!==(stock>0))return 'Наличие и срок уточняются';
  if(stock>=qty)return 'в наличии';
  if(stock>0)return `Локальный остаток: ${stock} из ${qty} · срок уточняется`;
  return 'Под заказ · срок уточняется';
}

export function ShopCart() {
  const {me}=useMe();
  return <BuyerCheckout key={JSON.stringify([me?.id,getSessionEpoch(),partsContextSuffix(partsContext())])}/>;
}

function BuyerCheckout(){
  const checkoutToast=useToast();
  const contextParams = new URLSearchParams(partsContextSuffix(partsContext()));
  const selectedVehicleFromLink = contextParams.get('vehicleId');
  const selectedTrailerFromLink=contextParams.get('trailerId');
  const fromServiceBooking = !!contextParams.get('bookingId');
  const { me } = useMe();
  const c = useShopPrivateLoad<any>(() => get('/api/shop?light=1'), []);
  // A failure is NOT "zero active jobs": it must not silently invalidate
  // a user's master-delivery selection or let the UI use stale job IDs.
  const live = useShopPrivateLoad<any[]>(() => get('/api/orders'), []);
  const [cart, setCart] = useCart();
  const selectedIds = Object.keys(cart).sort().join(',');
  const [vehicleId, setVehicleId] = useState(selectedVehicleFromLink??'');
  const [trailerId,setTrailerId]=useState(selectedTrailerFromLink??'');
  const contextSuffix=fromServiceBooking?partsContextSuffix(contextParams)
    :partsContextSuffix(new URLSearchParams({vehicleId,trailerId}));
  const selection = useShopPrivateLoad<{products:any[]}>(async(isCurrent)=>{
    if(!c.data?.enabled || !selectedIds) return {products:[]};
    // The API intentionally caps each read at 50 IDs. Never use its first
    // 50 results as if they described all lines in a larger saved cart.
    const ids=selectedIds.split(',').filter(Boolean);
    const pages=[];
    for(let i=0;i<ids.length;i+=50) {
      // A previous page may resolve after account/token/query invalidation.
      // Never send the remaining IDs using another session's bearer.
      if(!isCurrent())throw new Error('Запрос больше не актуален');
      const part=await get(`/api/shop/selection?ids=${encodeURIComponent(ids.slice(i,i+50).join(','))}${contextSuffix?'&'+contextSuffix.slice(1):''}`);
      if(contextSuffix&&part.fitmentVersion!==1)throw new Error('Сервер не подтвердил применяемость');
      if(!isCurrent())throw new Error('Запрос больше не актуален');
      pages.push(...(part.products??[]));
    }
    return {products:pages};
  },[c.data?.enabled,selectedIds,contextSuffix]);
  const hasSelection=!!selectedIds;
  const vehicles = useShopPrivateLoad<any[]>(() => c.data?.enabled && hasSelection
    ? get('/api/vehicles') : Promise.resolve([]), [c.data?.enabled, hasSelection]);
  // Keep the requested ID until verified or explicitly changed. A cart refresh
  // must never reapply the initial link over the buyer's manual selection.
  const mayChooseTrailer=canChooseTrailer(me);
  const trailers=useShopPrivateLoad<{items:any[]}>(()=>mayChooseTrailer&&c.data?.enabled&&hasSelection?get('/api/me/mini-trailers'):Promise.resolve({items:[]}),[mayChooseTrailer,c.data?.enabled,hasSelection]);
  const activeTrailers=(trailers.data?.items??[]).filter(t=>!t.archived_at);
  const { busy, run } = useAction();
  const [delivery, setDelivery] = useState<'pickup' | 'delivery' | 'master' | ''>('');
  const [address, setAddress] = useState('');
  const [orderId, setOrderId] = useState('');
  const [payment, setPayment] = useState<'on_receipt' | 'invoice'>('on_receipt');
  const [comment, setComment] = useState('');
  const [pending,setPending]=useState<PendingCheckout|null>(null);
  const [recoveryError,setRecoveryError]=useState('');
  const [receipt,setReceipt]=useState<ReturnType<typeof matchingReceipt>>(null);
  const [storageReady,setStorageReady]=useState(false);
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const submitLock=useRef(false);
  const latestOwner=useRef(me?.id);
  latestOwner.current=me?.id;
  useEffect(()=>{
    // Form selections and free-text belong to one account and may not
    // leak into the next fleet owner's checkout in the same SPA session.
    setOrderId('');setDelivery('');
    setAddress('');setComment('');setPayment('on_receipt');
    setPending(null);setReceipt(null);setRecoveryError('');setStorageReady(false);
    if(me?.id){
      try{setPending(readPendingCheckout(sessionStorage,me.id));setStorageReady(true);}
      catch{setRecoveryError('Не удалось прочитать сохранённое подтверждение заказа. Оформление заблокировано.');}
    }
    const invalidate=()=>{setPending(null);setReceipt(null);setStorageReady(false);};
    window.addEventListener('traksos-auth-session-change',invalidate);
    return()=>window.removeEventListener('traksos-auth-session-change',invalidate);
  },[me?.id]);
  const d = c.data;
  const recoveryPanel=<>{recoveryError&&<p className="banner warn" role="alert">{recoveryError}</p>}
    {pending&&<div className="banner warn" role="status">
      <b>Предыдущая отправка требует проверки</b>
      <p>Проверьте подтверждение без создания нового заказа. Если заказ ещё не найден, это не означает, что он не был отправлен. Повтор возможен только с той же корзиной и параметрами.</p>
      <button className="btn ghost small" disabled={busy||!!receipt} onClick={recover}>Проверить отправленный заказ</button>
      {receipt&&<><p>Заказ найден: {receipt.id}. Статус: {receipt.status==='cancelled'?'отменён':'зафиксирован сервером'}.</p>
        <a href="#/shop/history" className="btn ghost small">Открыть историю покупок</a>
        <button className="btn ghost small" disabled={busy} onClick={acknowledgeReceipt}>Подтвердить результат{sameReceiptCart(receipt.items,cart)?' и очистить корзину':''}</button></>}
    </div>}</>;
  if (!d) return <main><Back to="shop" label="Магазин" />{recoveryPanel}
    <Loading error={c.error} />
    {c.error && <button className="btn ghost small" onClick={c.reload}>Повторить загрузку магазина</button>}
  </main>;
  if (!d.enabled) return <main><Back to="shop" label="Магазин" /><h1>Магазин закрыт</h1>{recoveryPanel}</main>;
  const allIds=Object.keys(cart);
  const productsById=new Map<string,any>((selection.data?.products??[]).map((p:any)=>[p.id,p]));
  const lines=Object.entries(cart).map(([id,qty])=>({p:productsById.get(id),qty}))
    .filter((entry):entry is {p:any;qty:number}=>!!entry.p);
  const missing=selection.data?allIds.filter(id=>!productsById.has(id)):[];
  const pricesComplete=!!selection.data&&!selection.error&&lines.length===allIds.length;
  const fullyVerified=!!selectedIds&&!!selection.data&&!selection.error&&
    (!contextSuffix||lines.every(({p})=>p.fitConfirmed===true))&&lines.length===allIds.length&&lines.length>0&&lines.length<=50;
  const goods=lines.reduce((sum,item)=>sum+item.p.price*item.qty,0);
  const dl=d.delivery;
  const open=(live.data??[]).filter((o:any)=>
    ['accepted','en_route','arrived','working'].includes(o.status));
  const opts=([['pickup','Самовывоз',dl.pickupAddress||'адрес пришлём'],
    ['delivery','Доставка',[rub(dl.deliveryPrice),dl.deliveryNote].filter(Boolean).join(' · ')],
    ['master','С мастером на заявке','мастер привезёт на выезд']] as const)
    .filter(([k])=>k==='pickup'?dl.pickup:k==='delivery'?dl.delivery:
      dl.withMaster&&!!live.data&&open.length>0);
  const total=goods+(delivery==='delivery'?dl.deliveryPrice:0);
  const setQty=(id:string,q:number)=>{
    if(busy||submitLock.current)return;
    const next={...cart};
    if(q<=0)delete next[id];else next[id]=Math.min(99,q);
    setCart(next);
  };
  const orderValid=delivery==='master'?!!live.data&&open.some((o:any)=>o.id===orderId):
    delivery==='pickup'?!!dl.pickup:delivery==='delivery'?!!dl.delivery&&!!address.trim():false;
  const selectedVehicleValid=!vehicleId||
    (!!vehicles.data&&vehicles.data.some((v:any)=>v.id===vehicleId));
  const selectedTrailerValid=!trailerId||(mayChooseTrailer&&activeTrailers.some(t=>t.id===trailerId)&&!vehicleId);
  const maySubmit=fullyVerified&&orderValid&&selectedVehicleValid&&selectedTrailerValid&&
    !busy&&!submitLock.current&&!receipt&&storageReady&&d.checkoutIdempotencyVersion===1;
  async function recover(){
    if(!me?.id||!pending||submitLock.current||!getToken())return;
    const actor=me.id,token=getToken(),epoch=getSessionEpoch(),key=pending.key;
    const current=()=>mounted.current&&latestOwner.current===actor&&getToken()===token&&getSessionEpoch()===epoch;
    submitLock.current=true;
    try{
      const response=await run(()=>get('/api/shop/checkout-receipt',{idempotencyKey:key}),null);
      if(!current())return;
      const verified=matchingReceipt(response,key);
      setReceipt(verified);
      setRecoveryError(verified?'':'Подтверждение пока не получено. Не создавайте другой заказ вслепую.');
    }finally{submitLock.current=false;}
  }
  function acknowledgeReceipt(){
    if(!me?.id||!pending||!receipt||submitLock.current||!getToken())return;
    try{
      if(readPendingCheckout(sessionStorage,me.id)?.key!==pending.key)throw Error('Pending checkout changed');
      if(sameReceiptCart(receipt.items,readCartFor(me.id)))setCart({});
      clearPendingCheckout(sessionStorage,me.id,pending.key);
      setPending(null);setReceipt(null);setRecoveryError('');
    }catch{setRecoveryError('Не удалось завершить восстановление. Повторите проверку.');}
  }
  async function submit(){
    if(!maySubmit||!me?.id||!getToken()||submitLock.current)return;
    const actor=me.id,token=getToken(),epoch=getSessionEpoch();
    const current=()=>mounted.current&&latestOwner.current===actor&&getToken()===token&&getSessionEpoch()===epoch;
    const payload={
      ...(vehicleId||trailerId?{requireFitment:true}:{}),
      items:lines.map((item)=>({productId:item.p.id,qty:item.qty})),
      delivery,address:delivery==='delivery'?address.trim():null,orderId:delivery==='master'?orderId:null,
      payment,comment:comment.trim()||null,vehicleId:vehicleId||null,garageTrailerId:trailerId||null,
    };
    submitLock.current=true;
    try{
      setRecoveryError('');
      // Recheck the capability before a keyed POST, including after reload.
      const capability=await get<any>('/api/shop?light=1');
      if(!current())return;
      if(capability?.checkoutIdempotencyVersion!==1||!capability.enabled){
        setRecoveryError('Безопасное оформление пока недоступно. Заказ не отправлен.');return;
      }
      const fingerprint=await checkoutFingerprint(payload);
      if(!current())return;
      let saved=readPendingCheckout(sessionStorage,actor);
      const reused=saved!==null;
      if(saved&&saved.fingerprint!==fingerprint){
        setPending(saved);setRecoveryError('Параметры изменились. Сначала проверьте предыдущий заказ.');return;
      }
      if(!saved){
        saved={key:newCheckoutKey(),fingerprint};
        writePendingCheckout(sessionStorage,actor,saved);
      }
      setPending(saved);
      const key=saved.key;
      let unavailableDelivery=false,fitChanged=false;
      const created=await run(async()=>{
        try{return await post('/api/shop/orders',payload,{idempotencyKey:key});}
        catch(error){
          if(!reused&&(error as any)?.status===409&&(error as any)?.code==='fitment_changed'){fitChanged=true;return null;}
          if(!mayCorrectNewCheckout(reused,error))throw error;
          unavailableDelivery=true;
          return null;
        }
      },null);
      if(!current())return;
      if(fitChanged&&readPendingCheckout(sessionStorage,actor)?.key===key){
        clearPendingCheckout(sessionStorage,actor,key);setPending(null);
        setRecoveryError('Изменилась применяемость. Заказ не отправлен.');selection.reload();return;
      }
      if(unavailableDelivery&&readPendingCheckout(sessionStorage,actor)?.key===key){
        clearPendingCheckout(sessionStorage,actor,key);
        setPending(null);
        setDelivery('');
        setRecoveryError('Этот способ получения сейчас недоступен. Выберите другой и отправьте заказ заново.');
        void c.reload();
        return;
      }
      if(confirmsShopCheckout(created,payload)){
        // Keep cart if another tab changed it during the request.
        if(sameReceiptCart(payload.items,readCartFor(actor)))setCart({});
        clearPendingCheckout(sessionStorage,actor,key);
        setPending(null);
        checkoutToast('Заказ оформлен. Он доступен в разделе «Мои покупки».');
        go('shop');
      }else{
        setRecoveryError('Не получили подтверждение. Проверьте отправленный заказ.');
      }
    }catch{
      if(current())setRecoveryError('Оформление не подтверждено. Проверьте предыдущий заказ или повторите с неизменными параметрами.');
    }finally{
      submitLock.current=false;
    }
  }
  return (
    <main className="shop-buyer journey">
      <a className="note" href={contextSuffix?'#/shop'+contextSuffix:partsContext().get('section')==='traksos'?'#/shop/traksos':'#/shop/parts'}>← Магазин</a>
      <div className="journey-hero"><div><h1>Корзина</h1><BuyerCard/></div><ShopArt kind="cart"/></div>
      {fromServiceBooking && <div className="note">Подбор открыт из ремонта СТО. Заказ товаров не меняет стоимость ремонта и не добавляет детали в смету автоматически.</div>}
      {selection.error && <div className="banner warn" role="alert">
        Не удалось перепроверить цену и доступность выбранных деталей: {selection.error}
        <button className="btn ghost small" onClick={selection.reload}>Повторить проверку товаров</button>
        {contextSuffix&&<a href="#/shop/cart">Открыть корзину без привязки</a>}
      </div>}
      {allIds.length>50 && <div className="banner warn" role="alert">
        В заказе допускается не более 50 разных позиций. Уберите лишние товары перед оформлением.
      </div>}
      {missing.length>0 && <div className="banner warn" role="alert">
        {missing.length} позиций уже недоступны в магазине. Удалите их из корзины перед оформлением.
        <div className="row">
          {missing.map(id=><button key={id} className="btn ghost small"
            disabled={busy} onClick={()=>setQty(id,0)}>Убрать недоступную позицию</button>)}
        </div>
      </div>}
      {live.error && <div className="banner warn" role="alert">
        Не удалось проверить активные ремонтные заявки: {live.error}
        <button className="btn ghost small" onClick={live.reload}>Повторить проверку заявок</button>
      </div>}
      {vehicles.error && <div className="banner warn" role="alert">
        Не удалось проверить гараж: {vehicles.error}
        <button className="btn ghost small" onClick={vehicles.reload}>Повторить проверку гаража</button>
      </div>}
      {recoveryPanel}
      {d.checkoutIdempotencyVersion!==1&&<p className="banner warn">Безопасное оформление пока недоступно на сервере.</p>}
      {!lines.length ? <div className="empty">{selection.error ?? (selectedIds ? (missing.length===allIds.length&&missing.length>0?'Нет доступных позиций. Уберите недоступные товары.':'Проверяем актуальную цену и наличие…') : 'Корзина пуста')}{!selectedIds&&!selection.error&&<a className="btn" href={contextSuffix?'#/shop'+contextSuffix:partsContext().get('section')==='traksos'?'#/shop/traksos':'#/shop/parts'}>Выбрать товары</a>}</div> : <>
        <div className="stack">
          {lines.map(({ p, qty }) => (
            <div key={p.id} className="card shop-item">
              <CatalogThumb product={p} />
              <div className="stack" style={{ gap: 2, flex: 1, minWidth: 0 }}><b>{p.name}</b>
                <span className="note">{[p.brand,p.article].filter(Boolean).join(' · ')}</span>
                {contextSuffix&&(p.fitConfirmed?<span className="shop-fit-ok">✓ Совместимость подтверждена</span>:
                  <span className="banner warn">Нет подтверждения для этой техники. Уберите товар или измените выбор.</span>)}
                <span className="note">{rub(p.price)} · {cartLineAvailability(p,qty)}</span></div>
              <div className="shop-heading">
                <strong>{rub(p.price*qty)}</strong>
                <div className="row" style={{ flexWrap: 'nowrap', gap: 4 }}>
                <button className="bell" aria-label="Меньше" disabled={busy} onClick={() => setQty(p.id, qty - 1)}>−</button>
                <b style={{ minWidth: 20, textAlign: 'center' }}>{qty}</b>
                <button className="bell" aria-label="Больше" disabled={busy||qty>=99} onClick={() => setQty(p.id, qty + 1)}>+</button>
                </div>
              </div>
            </div>
          ))}
        </div>
        <section className="card journey-block">
          <h2>Техника</h2>
          <Field label="Машина · по желанию">
            <select className="field" value={vehicleId} onChange={(e) => {setVehicleId(e.target.value);if(e.target.value)setTrailerId('');}}>
              <option value="">Без привязки к машине</option>
              {!selectedVehicleValid&&<option value={vehicleId}>{vehicles.data||vehicles.error?'Машина недоступна':'Проверяем машину…'}</option>}
              {((vehicles.data ?? []) as any[]).map((v: any) =>
                <option key={v.id} value={v.id}>{[v.brand, v.model, v.plate || v.trailer_plate].filter(Boolean).join(' ')}</option>)}
            </select>
          </Field>
          {(mayChooseTrailer||trailerId)&&<Field label="Отдельный прицеп"><select className="field" value={trailerId} onChange={e=>{setTrailerId(e.target.value);if(e.target.value)setVehicleId('');}}><option value="">Без привязки к прицепу</option>{trailerId&&!activeTrailers.some(t=>t.id===trailerId)&&<option value={trailerId}>Прицеп недоступен — проверьте выбор</option>}{activeTrailers.map(t=><option key={t.id} value={t.id}>{[t.brand,t.model,t.plate].filter(Boolean).join(' · ')}</option>)}</select>{trailers.error&&<button type="button" className="btn ghost small" onClick={trailers.reload}>Обновить список</button>}</Field>}
          {((!selectedVehicleValid&&(vehicles.data||vehicles.error))||(!selectedTrailerValid&&(trailers.data||trailers.error)))&&
            <span className="banner warn" role="alert">Выберите доступную технику или снимите привязку перед оформлением.</span>}
          <span className="note">Покупка появится в истории выбранной техники. Для проверки совместимости могут потребоваться VIN и данные агрегата.</span>
        </section>
        <section className="card journey-block">
          <h2>Как получить</h2>
          {!opts.length&&<p role="status">Нет доступных способов получения</p>}
          {opts.map(([k, n, h]) => <button key={k} className="opt" aria-pressed={delivery === k} onClick={() => setDelivery(k)}>
            <span aria-hidden="true" className="journey-radio"/>
            <span><b>{n}</b><small>{h}</small></span>
          </button>)}
          {delivery === 'delivery' && <Field label="Куда привезти"><input className="field" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Адрес или стоянка" /></Field>}
          {delivery === 'master' && (
            <Field label="По какой заявке">
              <select className="field" value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                <option value="">Выберите заявку</option>
                {open.map((o: any) => <option key={o.id} value={o.id}>№{o.number} · {o.address ?? o.service}</option>)}
              </select>
            </Field>
          )}
        </section>
        <section className="card journey-block">
        <h2>Оформление</h2>
        {me?.company_inn && (
          <div className="grid2">
            <button className="seg" aria-pressed={payment === 'on_receipt'} onClick={() => setPayment('on_receipt')}>При получении</button>
            <button className="seg" aria-pressed={payment === 'invoice'} onClick={() => setPayment('invoice')}>По счёту</button>
          </div>
        )}
        <Field label="Комментарий · по желанию"><input className="field" value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        <dl className="kv journey-total">
          <dt>{pricesComplete?'Товары':'Товары с подтверждённой ценой'}</dt><dd>{rub(goods)}</dd>
          {delivery === 'delivery' && <><dt>Доставка</dt><dd>{rub(dl.deliveryPrice)}</dd></>}
          <dt>Итого</dt><dd><b>{pricesComplete?rub(total):'Уточняется'}</b></dd>
        </dl>
        <button className="btn" disabled={!maySubmit} onClick={submit}>{pending?'Повторить с теми же параметрами':'Оформить заказ'}</button>
        <span className="note">Что есть в наличии — отложим сразу. Под заказ — уточним срок и напишем.</span>
        </section>
      </>}
    </main>
  );
}

// ═══════════════ Админ: магазин ═══════════════

async function resizeImage(file: File): Promise<string> {
  // Browser decoding is not free. Never allocate huge canvases or accept
  // arbitrary image/* formats that the server will reject after upload.
  if (!['image/jpeg','image/png','image/webp'].includes(file.type))
    throw new Error('Выберите фотографию JPEG, PNG или WEBP');
  if (file.size > 10_000_000)
    throw new Error('Исходная фотография слишком большая (максимум 10 МБ)');
  const url=URL.createObjectURL(file);
  try {
    const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
      const image=new Image();
      image.onload=()=>resolve(image);
      image.onerror=()=>reject(new Error('Не удалось открыть фотографию'));
      image.src=url;
    });
    if (!img.naturalWidth || !img.naturalHeight ||
        img.naturalWidth*img.naturalHeight>40_000_000)
      throw new Error('Слишком высокое разрешение фотографии');
    const factor=Math.min(1,800/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*factor));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*factor));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('Устройство не поддерживает обработку фотографии');
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const encoded=canvas.toDataURL('image/jpeg',0.82);
    if(encoded.length>2_000_000)
      throw new Error('Фотография после обработки больше допустимых 1,5 МБ');
    return encoded;
  }finally{
    URL.revokeObjectURL(url);
  }
}

function VehicleArchive(){
  const cats=useShopPrivateLoad<any>(()=>get('/api/shop?light=1'),[]);
  const [vehicleId,id]=useState(''),[category,choose]=useState('brakes'),[query,filter]=useState('');
  const [rawSheet,changeSheet]=useState('');
  const sheet=rawSheet.split(/[;\n]/).map(s=>s.trim()).filter(Boolean);
  const [data,set]=useState<any>(null),[articles,select]=useState<string[]>([]),[evidence,note]=useState('');
  const {busy,run}=useAction();
  function reset(){set(null);select([]);note('');}
  async function submit(action:'preview'|'add'|'remove'){
    const result=await run(()=>post('/api/admin/shop/archive',{
      action,vehicleId:vehicleId.trim(),category,query:query.trim(),...(sheet.length?{sheet}:{}),
      ...(action==='preview'?{}:{revision:data.revision,evidence:evidence.trim(),articles})
    }),action==='preview'?null:'Применяемость обновлена');
    if(result){reset();if(action==='preview')set(result);}
  }
  const confirmed=new Set<string>((data?.current??[]).map((r:any)=>r.article));
  const pending=(data?.list??[]).filter((r:any)=>!confirmed.has(r.article));
  const ready=!busy&&evidence.trim().length>=3&&articles.length>0;
  return <details className="card stack">
    <summary>Заводские номера по карточке машины</summary>
    <p className="note">Внесите номера из ведомости именно этой машины. Совпадения по модели остаются только для предварительной сверки; наличие VIN само по себе не подтверждает применяемость.</p>
    <fieldset className="stack" disabled={busy} style={{border:0,padding:0,minWidth:0}}>
      <input className="field" placeholder="ID карточки автомобиля" value={vehicleId} onChange={e=>{reset();id(e.target.value)}}/>
      <select className="field" aria-label="Узел" value={category} onChange={e=>{reset();choose(e.target.value)}}>
        {Object.entries(cats.data?.categories??{}).filter(([k])=>!['kit','traksos'].includes(k)).map(([k,v])=><option key={k} value={k}>{String(v)}</option>)}
      </select>
      <input className="field" disabled={!!sheet.length} placeholder="Часть номера для уточнения" value={query} onChange={e=>{reset();filter(e.target.value)}}/>
      <textarea className="field" rows={3} aria-label="Номера из ведомости VIN" placeholder="Заводские номера из ведомости VIN, по одному в строке" value={rawSheet}
        onChange={e=>{reset();changeSheet(e.target.value)}}/>
      <span className="note">{sheet.length} из 100 строк · {sheet.length>100?'Разделите список на несколько частей':'Можно разделять номера точкой с запятой'}</span>
      <button type="button" className="btn ghost" disabled={!vehicleId.trim()||sheet.length>100} onClick={()=>submit('preview')}>Сверить с карточкой</button>
      {data&&<>
        <strong>{data.vehicle} · {data.vinEnd?'VIN …'+data.vinEnd:'Нет VIN'}</strong>
        <span className="note">Подтверждено · {confirmed.size}　На сверку · {pending.length}{data.total>data.list.length?' (уточните номер для остальных)':''}</span>
        {data.missing?.length>0&&<div className="banner warn">Нет в этом узле для выбранной модели · {data.missing.join(', ')}</div>}
        {[...data.current,...pending].map((r:any)=><label className="card" key={r.article}>
          <input type="checkbox" checked={articles.includes(r.article)} disabled={r.rank<0||(!articles.includes(r.article)&&articles.length>=100)}
            onChange={e=>select(e.target.checked?[...articles,r.article]:articles.filter(x=>x!==r.article))}/>
          <b> {r.article}</b> {r.name}
          {r.status&&<div className={r.rank<0?'banner warn':'note'}>{r.status}</div>}
          {(data.categoryConflicts??[]).filter((c:any)=>c.brand===r.brand&&c.article===r.article).map((c:any)=><div className="banner warn" key={c.brand+':'+c.article}>
            <b>Разные разделы в источниках</b>
            <div>Подробный архив: {c.browseCategories.map((k:string)=>cats.data?.categories?.[k]??k).join(', ')}</div>
            <div>Коммерческий справочник: {cats.data?.categories?.[c.directoryCategory]??c.directoryCategory}</div>
            <div>Классификация требует сверки. Это не подтверждает применяемость.</div>
          </div>)}
          {r.details?.length>0&&<div className="note">{r.details[0]}
            {r.details.length>1&&<details><summary>Другие исполнения · {r.details.length-1}</summary>
              {r.details.slice(1).map((text:string)=><div key={text}>{text}</div>)}</details>}</div>}
          <div className="note">{confirmed.has(r.article)?'Подтверждено · '+r.evidence:r.note||'Сверьте исполнение'}</div>
        </label>)}
        <input className="field" placeholder="Документ сверки или причина снятия" maxLength={400} value={evidence} onChange={e=>note(e.target.value)}/>
        <button type="button" className="btn" disabled={!ready||!data.vinEnd||!sheet.length||articles.some(x=>confirmed.has(x))} onClick={()=>submit('add')}>Подтвердить по ведомости · {articles.length}</button>
        <button type="button" className="btn ghost" disabled={!ready||articles.some(x=>!confirmed.has(x))} onClick={()=>submit('remove')}>Снять подтверждение</button>
      </>}
    </fieldset>
  </details>;
}

export function AdminShop() {
  const {me}=useMe();
  const [tab, setTab] = useState<'orders' | 'products' | 'catalog' | 'photos' | 'settings'>('orders');
  return (
    <div className="stack shop-team" key={(me?.id??'signed-out')+':'+(getToken()??'no-token')}>
      <ShopSwitch />
      <div className="scroll-x" role="tablist">
        {([['orders', 'Заказы'], ['products', 'Товары'], ['catalog', 'Справочник'], ['photos','Фото покупателей'], ['settings', 'Получение и тексты']] as const).map(([k, n]) => <button key={k} className="chip" role="tab" aria-selected={tab===k} aria-pressed={tab === k} onClick={() => setTab(k)}>{n}</button>)}
      </div>
      {tab === 'orders' && <AdminShopOrders />}
      {tab === 'products' && <AdminProducts />}
      {tab === 'catalog' && <><VehicleArchive/><AdminShopCatalog /></>}
      {tab === 'photos' && <BuyerPhotoModerationQueue />}
      {tab === 'settings' && <ShopSettings />}
    </div>
  );
}

function BuyerPhotoModerationQueue(){
 const [cursors,setCursors]=useState<(string|null)[]>([null]);
 const after=cursors[cursors.length-1],path='/api/admin/shop/photo-submissions';
 const data=useShopPrivateLoad<{items:BuyerPhotoQueueItem[];next:string|null}>(()=>get(path+(after?'?after='+encodeURIComponent(after):'')),[after]);
 const {busy,run}=useAction();
 const [selected,setSelected]=useState<string|null>(null),[preview,setPreview]=useState(''),[reason,setReason]=useState(''),[identity,setIdentity]=useState(false),[rights,setRights]=useState(false),[privacy,setPrivacy]=useState(false),[error,setError]=useState('');
 const active=data.data?.items.find(x=>x.id===selected),key=active?active.id+':'+active.revision:'';
 const previewReady=!!key&&preview===key;
 const lock=useRef(false),mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{setPreview('');setReason('');setIdentity(false);setRights(false);setPrivacy(false);},[key]);
 async function decide(decision:'accepted'|'rejected'){
  if(!active||lock.current||!getToken()||!buyerPhotoReviewAllowed(decision,reason,previewReady,[identity,rights,privacy]))return;
  lock.current=true;const epoch=getSessionEpoch();setError('');
  try{
   const r=await run(()=>put<{item:BuyerPhoto}>(path+'/'+encodeURIComponent(active.id),{expectedRevision:active.revision,decision,identityConfirmed:identity,rightsConfirmed:rights,privacyConfirmed:privacy,reason:reason.trim()}),null);
   if(!mounted.current||getSessionEpoch()!==epoch)return;
   if(r?.item?.state===decision)setSelected(null);
   else setError('Решение не подтверждено. Перечитайте очередь перед повтором.');
   data.reload();
  }finally{lock.current=false;}
 }
 return <section className="card stack">
  <h2>Проверка фото покупателей</h2><p className="note">Сверьте маркировку, вариант, разъём и комплектацию, убедитесь в правах и отсутствии персональных данных. Одобрение публикует снимок в галерее. Выплат нет.</p>
  {!data.data?<><Loading error={data.error}/>{data.error&&<button className="btn ghost small" onClick={data.reload}>Обновить очередь</button>}</>:<>
   {!data.data.items.length&&<div className="empty">На этой странице нет снимков на проверке.</div>}
   {data.data.items.map(x=><button type="button" key={x.id} className="btn ghost small" aria-pressed={selected===x.id} onClick={()=>setSelected(x.id)}>{x.brand} {x.article} — {x.name} · {galleryAngles[x.angle]}</button>)}
   {active&&<div className="card stack">
    <b>{active.brand} {active.article} — {active.name}</b>
    <GalleryPhoto key={key} productId={active.productId} image={active} admin sourcePath={path+'/'+encodeURIComponent(active.id)+'/image'} onReady={()=>setPreview(key)}/>
    <label className="agree"><input type="checkbox" disabled={busy||!previewReady} checked={identity} onChange={e=>setIdentity(e.target.checked)}/><span>Точный артикул и вариант подтверждены</span></label>
    <label className="agree"><input type="checkbox" disabled={busy||!previewReady} checked={rights} onChange={e=>setRights(e.target.checked)}/><span>Проверены права на публикацию</span></label>
    <label className="agree"><input type="checkbox" disabled={busy||!previewReady} checked={privacy} onChange={e=>setPrivacy(e.target.checked)}/><span>В кадре нет персональных данных</span></label>
    <Field label="Обоснование решения"><textarea className="field" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></Field>
    <div className="row"><button className="btn small" disabled={busy||!buyerPhotoReviewAllowed('accepted',reason,previewReady,[identity,rights,privacy])} onClick={()=>decide('accepted')}>Одобрить и опубликовать</button>
    <button className="btn ghost small" disabled={busy||!buyerPhotoReviewAllowed('rejected',reason,previewReady,[identity,rights,privacy])} onClick={()=>decide('rejected')}>Отклонить</button></div>
   </div>}
   <div className="row"><button className="btn ghost small" disabled={busy||cursors.length===1} onClick={()=>{setSelected(null);setCursors(x=>x.slice(0,-1));}}>Назад</button><button className="btn ghost small" disabled={busy||!data.data.next} onClick={()=>{const next=data.data?.next;if(next){setSelected(null);setCursors(x=>[...x,next]);}}}>Дальше</button><button className="btn ghost small" disabled={busy} onClick={()=>{setSelected(null);data.reload();}}>Обновить</button></div>
  </>}
  {error&&<div className="banner warn" role="alert">{error}</div>}
 </section>;
}
function ShopSwitch() {
  const s = useShopPrivateLoad<any>(() => get('/api/admin/settings'), []);
  const { busy, run } = useAction();
  if (!s.data) return <div className="stack">
    <Loading error={s.error}/>
    {s.error&&<button className="btn ghost small" onClick={s.reload}>Повторить загрузку настроек магазина</button>}
  </div>;
  const on = s.data.shop.enabled;
  return (
    <div className={`banner col ${on ? '' : 'warn'}`}>
      <b>Магазин {on ? 'открыт для клиентов' : 'закрыт — клиенты видят «скоро»'}</b>
      <span className="note">{on ? 'Если что-то сбоит — закройте: новые заказы перестанут приниматься, уже оформленные останутся у вас и у клиентов.' : `Клиент видит: «${s.data.shop.closedTitle}». Товары можно готовить заранее.`}</span>
      <button className="btn ghost small" disabled={busy || !on} onClick={async () => { if (await run(() => put('/api/admin/settings/shop', { enabled: false }), 'Магазин закрыт')) s.reload(); }}>{on ? 'Закрыть магазин' : 'Магазин закрыт до приёмки'}</button>
      {!on && <small className="note">Открытие магазина для клиентов заблокировано до отдельной проверки и утверждённого выпуска. Администратор может готовить каталог без публикации.</small>}
    </div>
  );
}

function ShopSettings() {
  const s = useShopPrivateLoad<any>(() => get('/api/admin/settings'), []);
  const { busy, run } = useAction();
  const [f, setF] = useState<any>(null);
  useEffect(() => { if (s.data && !f) setF(s.data.shop); }, [s.data]); // eslint-disable-line
  if (!s.data||!f) return <div className="stack">
    <Loading error={s.error}/>
    {s.error&&<button className="btn ghost small" onClick={s.reload}>Повторить загрузку условий</button>}
  </div>;
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  return (
    <div className="card">
      <Field label="Заголовок, когда закрыт"><input className="field" value={f.closedTitle} onChange={(e) => set('closedTitle', e.target.value)} /></Field>
      <Field label="Текст, когда закрыт"><textarea className="field" value={f.closedText} onChange={(e) => set('closedText', e.target.value)} /></Field>
      <Field label="Подзаголовок витрины"><input className="field" value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
      <label className="agree"><input type="checkbox" checked={f.pickup} onChange={(e) => set('pickup', e.target.checked)} /><span>Самовывоз</span></label>
      {f.pickup && <Field label="Адрес самовывоза"><input className="field" value={f.pickupAddress} onChange={(e) => set('pickupAddress', e.target.value)} /></Field>}
      <label className="agree"><input type="checkbox" checked={f.delivery} onChange={(e) => set('delivery', e.target.checked)} /><span>Доставка</span></label>
      {f.delivery && <div className="grid2">
        <Field label="Цена доставки"><RubInput value={f.deliveryPrice} onChange={(v) => set('deliveryPrice', v ?? 0)} /></Field>
        <Field label="Условия"><input className="field" value={f.deliveryNote} onChange={(e) => set('deliveryNote', e.target.value)} /></Field>
      </div>}
      <label className="agree"><input type="checkbox" checked={f.withMaster} onChange={(e) => set('withMaster', e.target.checked)} /><span>Передать с мастером на открытой заявке</span></label>
      <button className="btn" disabled={busy} onClick={async () => { const { enabled, ...rest } = f; void enabled; if (await run(() => put('/api/admin/settings/shop', rest), 'Сохранено')) s.reload(); }}>Сохранить</button>
    </div>
  );
}

const EMPTY = { category: 'other', name: '', spec: '', description: '', brand: '', article: '', searchTerms: '', price: null as number | null, stock: null as number | null, leadDays: 2, isKit: false, active: true, sort: 100 };

function AdminProducts() {
  const l = useShopPrivateLoad<any[]>(() => get('/api/admin/shop/products'), []);
  const cats = useShopPrivateLoad<any>(() => get('/api/shop'), []);
  const [edit, setEdit] = useState<any>(null);
  if (!l.data||!cats.data) return <div className="stack">
    <Loading error={l.error??cats.error}/>
    {(l.error||cats.error)&&<button className="btn ghost small"
      onClick={()=>{l.reload();cats.reload()}}>Повторить загрузку товаров</button>}
  </div>;
  if (edit) return <ProductForm p={edit} products={l.data} categories={cats.data.categories} onDone={() => { setEdit(null); l.reload(); }} />;
  return (
    <div className="stack">
      <details className="card">
        <summary>Наполнение разделов</summary>
        <span className="note">Активные товары и позиции с положительным остатком в нашем каталоге</span>
        {Object.keys(cats.data.categories).map(key=>{
          const active=l.data!.filter((p:any)=>p.active&&p.category===key);
          return <div key={key} className="between">
            <span>{cats.data!.categories[key]} · {active.length?active.length+' активных, в наличии '+active.filter((p:any)=>p.inStock).length:'Нет товаров'}</span>
            <button type="button" className="btn small ghost" onClick={()=>setEdit({...EMPTY,category:key,isKit:key==='kit'})}>Добавить</button>
          </div>;
        })}
      </details>
      <button className="btn" onClick={() => setEdit({ ...EMPTY })}>+ Добавить товар</button>
      {!l.data.length && <div className="empty">Товаров пока нет. Добавьте то, что есть в наличии.</div>}
      {l.data.map((p: any) => (
        <button key={p.id} className="card" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, textAlign: 'left', opacity: p.active ? 1 : 0.5 }} onClick={() => setEdit(p)}>
          <Thumb p={p} size={48} />
          <div className="stack" style={{ gap: 2, flex: 1, minWidth: 0 }}>
            <b>{p.isKit ? 'Набор · ' : ''}{p.name}</b>
            <span className="note">{rub(p.price)} · {p.stock == null ? 'под заказ' : `на складе ${p.stock} шт.`} · {p.categoryName}{p.active ? '' : ' · скрыт'}</span>
          </div>
          <span aria-hidden="true">›</span>
        </button>
      ))}
    </div>
  );
}

function ProductForm({ p, products, categories, onDone }: { p: any; products: any[]; categories: Record<string, string>; onDone: () => void }) {
  const { busy, run } = useAction();
  const [f, setF] = useState<any>({ ...p, spec: p.spec ?? '', description: p.description ?? '', brand: p.brand ?? '', article: p.article ?? '', searchTerms: p.searchTerms ?? '' });
  const [analogId, setAnalogId] = useState('');
  const [analogSource, setAnalogSource] = useState('');
  const [verified, setVerified] = useState(false);
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const [photoBusy,setPhotoBusy]=useState(false);
  const [photoError,setPhotoError]=useState('');
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  async function save() {
    const body: any = { category: f.category, name: f.name, spec: f.spec || null, description: f.description || null, brand: f.brand || null, article: f.article || null, searchTerms: f.searchTerms || null, price: f.price, stock: f.stock, leadDays: f.leadDays, isKit: f.isKit, active: f.active, sort: f.sort };
    if (photo !== undefined) body.photoDataUrl = photo;
    if (await run(() => (p.id ? put(`/api/admin/shop/products/${p.id}`, body) : post('/api/admin/shop/products', body)), 'Товар сохранён')) onDone();
  }
  return (
    <div className="card">
      <b>{p.id ? 'Товар' : 'Новый товар'}</b>
      <Field label="Название"><input className="field" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Розетка 15-контактная" /></Field>
      <div className="grid2">
        <Field label="Производитель детали"><input className="field" value={f.brand} maxLength={80} onChange={(e) => set('brand', e.target.value)} placeholder="VDO, WABCO, BPW…" /></Field>
        <Field label="Артикул"><input className="field" value={f.article} maxLength={100} onChange={(e) => set('article', e.target.value)} placeholder="Каталожный номер" /></Field>
      </div>
      <Field label="Синонимы для поиска"><input className="field" value={f.searchTerms} maxLength={400}
        onChange={(e) => set('searchTerms', e.target.value)} placeholder="Например: датчик скорости, импульсный…" /></Field>
      <Field label="Кратко — характеристики"><input className="field" value={f.spec} onChange={(e) => set('spec', e.target.value)} placeholder="24 В · ISO 12098" /></Field>
      <Field label="Описание · по желанию"><textarea className="field" value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
      <Field label="Категория" group>
        <div className="row">{Object.entries(categories).map(([k, n]) => <button key={k} type="button" className="chip" aria-pressed={f.category === k} onClick={() => setF({ ...f, category: k, isKit: k === 'kit' ? true : f.isKit })}>{n}</button>)}</div>
      </Field>
      <div className="grid2">
        <Field label="Цена"><RubInput value={f.price} onChange={(v) => set('price', v)} /></Field>
        <Field label="На складе, шт." hint="Пусто — под заказ"><input className="field" inputMode="numeric" value={f.stock ?? ''} onChange={(e) => set('stock', e.target.value === '' ? null : Math.max(0, parseInt(e.target.value.replace(/\D/g, '') || '0', 10)))} /></Field>
      </div>
      <div className="grid2">
        <Field label="Срок под заказ, дн."><input className="field" inputMode="numeric" value={f.leadDays} onChange={(e) => set('leadDays', parseInt(e.target.value.replace(/\D/g, '') || '0', 10))} /></Field>
        <Field label="Порядок" hint="Меньше — выше"><input className="field" inputMode="numeric" value={f.sort} onChange={(e) => set('sort', parseInt(e.target.value.replace(/\D/g, '') || '0', 10))} /></Field>
      </div>
      <label className="agree"><input type="checkbox" checked={f.isKit} onChange={(e) => set('isKit', e.target.checked)} /><span>Набор — показывать крупно сверху</span></label>
      <label className="agree"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} /><span>Показывать в магазине</span></label>
      <div className="row">
        {photo ? <img src={photo} alt="" width={64} height={64} style={{ borderRadius: 12, objectFit: 'cover' }} /> : p.hasPhoto && photo !== null ? <Thumb p={p} size={64} /> : null}
        <label className="btn ghost small">Фото
          <input type="file" accept="image/jpeg,image/png,image/webp" hidden
            disabled={busy||photoBusy} onChange={async(e)=>{
              const input=e.currentTarget,file=input.files?.[0];
              if(!file)return;
              setPhotoError('');setPhotoBusy(true);
              try{setPhoto(await resizeImage(file));}
              catch(error){setPhotoError(error instanceof Error?error.message:'Не удалось обработать фото');}
              finally{input.value='';setPhotoBusy(false);}
            }}/>
        </label>
        {(p.hasPhoto || photo) && <button type="button" className="btn ghost small"
          disabled={busy||photoBusy} onClick={() => {setPhoto(null);setPhotoError('');}}>Убрать фото</button>}
        {photoBusy && <span className="note" role="status">Подготавливаем фотографию…</span>}
        {photoError && <span className="banner warn" role="alert">{photoError}</span>}
      </div>
      <div className="grid2">
        <button className="btn" disabled={busy || photoBusy || f.name.trim().length < 2 || f.price == null} onClick={save}>Сохранить</button>
        <button className="btn ghost" onClick={onDone}>Назад</button>
      </div>
      {p.id && <AdminProductGallery key={p.id} productId={p.id} identityDirty={['category','name','brand','article','isKit','spec','description'].some(k=>(f[k]??'')!==(p[k]??''))}/>}
      {p.id && <AdminTechnicalSpecs key={p.id} productId={p.id} identityDirty={['category','name','brand','article','isKit','spec','description'].some(k=>(f[k]??'')!==(p[k]??''))}/>}
      {p.id&&<FitmentEditor key={p.id} productId={p.id}/>}
      {p.id && <SupplierMapping productId={p.id} />}
      {p.id && <div className="stack" style={{ gap: 8 }}>
        <b>Связать с аналогом из каталога</b>
        <select className="field" aria-label="Выберите аналог" value={analogId} onChange={(e) => setAnalogId(e.target.value)}>
          <option value="">Выберите другую деталь</option>
          {products.filter((x: any) => x.id !== p.id).map((x: any) =>
            <option key={x.id} value={x.id}>{x.brand ?? ''} {x.article ?? ''} — {x.name}</option>)}
        </select>
        <input className="field" aria-label="Источник кросс-номера" value={analogSource}
          onChange={(e) => setAnalogSource(e.target.value)} placeholder="Источник: каталог производителя, документ…" />
        <label className="agree"><input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
          <span>Подтверждаю кросс-артикул по указанному источнику (применяемость к VIN проверяется отдельно)</span></label>
        <button className="btn ghost small" disabled={busy || !analogId || analogSource.trim().length < 3}
          onClick={async () => { if (await run(() => post(`/api/admin/shop/products/${p.id}/analogs`,
            { analogId, source: analogSource, verified }), 'Связь сохранена')) { setAnalogId(''); setAnalogSource(''); setVerified(false); } }}>
          Сохранить связь с аналогом
        </button>
      </div>}
      {p.id && <button className="btn ghost small" disabled={busy} onClick={async () => { if (await run(() => del(`/api/admin/shop/products/${p.id}`), 'Товар скрыт')) onDone(); }}>Скрыть из магазина</button>}
    </div>
  );
}

function AdminProductGallery({productId,identityDirty}:{productId:string;identityDirty:boolean}){
 const path='/api/admin/shop/products/'+encodeURIComponent(productId)+'/gallery';
 const [opened,setOpened]=useState(false);
 const data=useShopPrivateLoad<{items:AdminGalleryImage[]}>(()=>opened?get(path):Promise.resolve({items:[]}),[productId,opened]);
 const {busy,run}=useAction();
 const [angle,setAngle]=useState<GalleryAngle>('front'),[source,setSource]=useState(''),[rights,setRights]=useState(''),[rightsConfirmed,setRightsConfirmed]=useState(false);
 const [image,setImage]=useState(''),[preparing,setPreparing]=useState(false),[error,setError]=useState('');
 const [selected,setSelected]=useState<string|null>(null),[identityReview,setIdentityReview]=useState(false),[rightsReview,setRightsReview]=useState(false),[deleteReason,setDeleteReason]=useState('');
 const mounted=useRef(false),lock=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const active=data.data?.items.find(x=>x.id===selected);
 const [previewed,setPreviewed]=useState('');
 const activeKey=active?active.id+':'+active.revision:'';
 const previewReady=!!activeKey&&previewed===activeKey;
 useEffect(()=>{setIdentityReview(false);setRightsReview(false);setDeleteReason('');setPreviewed('');},[activeKey]);
 const current=(token:string|null,epoch:number)=>mounted.current&&getToken()===token&&getSessionEpoch()===epoch;
 async function upload(){
  if(lock.current||identityDirty||!data.data||data.data.items.length>=12||!galleryUploadAllowed(image,angle,source,rights,rightsConfirmed)||!getToken())return;
  lock.current=true;const token=getToken(),epoch=getSessionEpoch();setError('');
  try{
   const result=await run(()=>post<{item:AdminGalleryImage}>(path,{angle,imageDataUrl:image,sourceNote:source.trim(),rightsNote:rights.trim(),rightsConfirmed:true}),null);
   if(!current(token,epoch))return;
   if(result?.item?.id){setImage('');setSource('');setRights('');setRightsConfirmed(false);setSelected(result.item.id);}
   else setError('Загрузка не подтверждена. Проверьте список: повтор одинакового изображения будет отклонён.');
   data.reload();
  }finally{lock.current=false;}
 }
 async function review(state:'published'|'withdrawn'){
  if(!active||lock.current||!data.data||identityDirty||!getToken()||(state==='published'&&(!previewReady||!identityReview||!rightsReview)))return;
  lock.current=true;const token=getToken(),epoch=getSessionEpoch();setError('');
  try{
   const result=await run(()=>put<{item:AdminGalleryImage}>(path+'/'+encodeURIComponent(active.id),{expectedRevision:active.revision,state,identityConfirmed:identityReview,rightsConfirmed:rightsReview}),null);
   if(!current(token,epoch))return;
   if(!result?.item?.revision)setError('Изменение не подтверждено. Перечитайте список перед повторной проверкой.');
   setIdentityReview(false);setRightsReview(false);data.reload();
  }finally{lock.current=false;}
 }
 async function remove(){
  if(!active||lock.current||!data.data||!getToken()||deleteReason.trim().length<3||!confirm('Удалить изображение без возможности восстановления?'))return;
  lock.current=true;const token=getToken(),epoch=getSessionEpoch();setError('');
  try{
   const result=await run(()=>post<{deleted:boolean}>(path+'/'+encodeURIComponent(active.id)+'/remove',{expectedRevision:active.revision,reason:deleteReason.trim()}),null);
   if(!current(token,epoch))return;
   if(result?.deleted){setSelected(null);setDeleteReason('');}
   else setError('Удаление не подтверждено. Перечитайте список.');
   data.reload();
  }finally{lock.current=false;}
 }
 return <div className="card stack" style={{gap:8}}>
  <button type="button" className="btn ghost small" aria-expanded={opened} onClick={()=>setOpened(x=>!x)}>Фотогалерея товара {opened?'▴':'▾'}</button>
  {opened&&<>
   <span className="note">До 12 фото. Сначала загрузка на проверку, затем отдельная публикация после сверки артикула, варианта и прав. Не загружайте чужие изображения без разрешения; исключите персональные данные в кадре.</span>
   {identityDirty&&<div className="banner warn">Сначала сохраните основные изменения товара и откройте его заново.</div>}
   {!data.data?<><Loading error={data.error}/>{data.error&&<button className="btn ghost small" onClick={data.reload}>Обновить список</button>}</>:<>
    <b>Фотографии · {data.data.items.length}/12</b>
    <div className="row" style={{flexWrap:'wrap'}}>{data.data.items.map(x=><button type="button" key={x.id} className="chip" aria-pressed={selected===x.id} onClick={()=>{setSelected(x.id);setIdentityReview(false);setRightsReview(false);setDeleteReason('');if(x.id!==selected)setPreviewed('');}}>{galleryAngles[x.angle]} · {galleryState[x.state]}</button>)}</div>
    {active&&<div className="card stack">
     <GalleryPhoto key={activeKey} productId={productId} image={active} admin onReady={()=>setPreviewed(activeKey)}/>
     <b>{galleryAngles[active.angle]} · {galleryState[active.state]}</b>
     <span className="note">Источник: {active.sourceNote}</span><span className="note">Права: {active.rightsNote}</span>
     {active.state!=='published'&&<>
      <label className="agree"><input type="checkbox" checked={identityReview} disabled={busy||identityDirty||!previewReady} onChange={e=>setIdentityReview(e.target.checked)}/><span>Сверил фото с точным артикулом и вариантом товара; персональных данных в кадре нет</span></label>
      <label className="agree"><input type="checkbox" checked={rightsReview} disabled={busy||identityDirty||!previewReady} onChange={e=>setRightsReview(e.target.checked)}/><span>Проверил разрешение на публикацию</span></label>
      <button className="btn small" disabled={busy||identityDirty||!previewReady||!identityReview||!rightsReview} onClick={()=>review('published')}>Опубликовать фото</button>
     </>}
     {active.state!=='withdrawn'&&<button className="btn ghost small" disabled={busy||identityDirty} onClick={()=>review('withdrawn')}>Снять с публикации</button>}
     <Field label="Причина удаления"><input className="field" maxLength={500} value={deleteReason} onChange={e=>setDeleteReason(e.target.value)}/></Field>
     <button className="btn ghost small" disabled={busy||deleteReason.trim().length<3} onClick={remove}>Удалить фото</button>
    </div>}
    <fieldset disabled={busy||preparing||identityDirty||data.data.items.length>=12} style={{border:0,padding:0,margin:0,minWidth:0}}>
     <Field label="Ракурс"><select className="field" value={angle} onChange={e=>setAngle(e.target.value as GalleryAngle)}>{Object.entries(galleryAngles).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></Field>
     <Field label="Фото с телефона (JPEG, PNG, WEBP)"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={async e=>{
      const input=e.currentTarget,file=input.files?.[0];if(!file)return;
      const token=getToken(),epoch=getSessionEpoch();setPreparing(true);setError('');setImage('');setRightsConfirmed(false);
      try{const result=await prepareGalleryImage(file);if(current(token,epoch))setImage(result);}
      catch(e){if(current(token,epoch))setError(e instanceof Error?e.message:'Не удалось обработать фото');}
      finally{input.value='';if(current(token,epoch))setPreparing(false);}
     }}/></Field>
     {preparing&&<span className="note">Обработка изображения…</span>}
     {image&&<img src={image} alt="Предпросмотр нового фото" style={{width:'100%',maxHeight:240,objectFit:'contain'}}/>}
     <Field label="Источник фотографии"><input className="field" maxLength={500} value={source} onChange={e=>setSource(e.target.value)}/></Field>
     <Field label="Основание использования"><textarea className="field" maxLength={500} value={rights} onChange={e=>setRights(e.target.value)}/></Field>
     <label className="agree"><input type="checkbox" checked={rightsConfirmed} onChange={e=>setRightsConfirmed(e.target.checked)}/><span>Подтверждаю право хранить и проверять это изображение</span></label>
    </fieldset>
    <button className="btn small" disabled={busy||preparing||identityDirty||data.data.items.length>=12||!galleryUploadAllowed(image,angle,source,rights,rightsConfirmed)} onClick={upload}>Загрузить на проверку</button>
    <button className="btn ghost small" disabled={busy} onClick={data.reload}>Обновить список</button>
   </>}
   {error&&<div className="banner warn" role="alert">{error}</div>}
  </>}
 </div>;
}

type TechnicalRecord={revision:string;attributes:Record<string,unknown>|null;sourceNote:string|null;updatedAt:string};
function AdminTechnicalSpecs({productId,identityDirty}:{productId:string;identityDirty:boolean}){
 const path='/api/admin/shop/products/'+encodeURIComponent(productId)+'/technical-specs';
 const [opened,setOpened]=useState(false);
 const data=useShopPrivateLoad<{item:TechnicalRecord|null}>(()=>opened?get(path):Promise.resolve({item:null}),[productId,opened]);
 const {busy,run}=useAction();
 const [draft,setDraft]=useState<TechnicalForm|null>(null);
 const [revision,setRevision]=useState<string|null>(null);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');
 const mounted=useRef(false),lock=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;}},[]);
 const loadDraft=()=>{
  if(!data.data)return;
  const item=data.data.item;
  setDraft(technicalDraft(item?.attributes??null,item?.sourceNote??null));
  setRevision(item?.revision??null);setError('');setMessage('');
 };
 const change=(key:keyof TechnicalForm,value:string)=>{setDraft(x=>x?{...x,[key]:value}:x);setError('');setMessage('');};
 const currentRevision=data.data?.item?.revision??null;
 const stale=!!draft&&!!data.data&&currentRevision!==revision;
 async function save(clear=false){
  if(!draft||!data.data||stale||identityDirty||lock.current||!getToken())return;
  let payload:ReturnType<typeof serializeTechnicalDraft>;
  try{payload=serializeTechnicalDraft(draft,clear);}catch(e){setError(e instanceof Error?e.message:'Проверьте характеристики');return;}
  if(clear&&!confirm('Отозвать все опубликованные характеристики до повторной проверки?'))return;
  lock.current=true;
  const token=getToken(),epoch=getSessionEpoch();
  setError('');setMessage('');
  try{
   const response=await run(()=>put<{item:TechnicalRecord|null}>(path,{expectedRevision:revision,...payload}),null);
   if(!mounted.current||getToken()!==token||getSessionEpoch()!==epoch)return;
   if(!response?.item?.revision){setError('Сохранение не подтверждено. Обновите сведения с сервера перед повторной записью.');data.reload();return;}
   setDraft(null);setRevision(null);setMessage(clear?'Характеристики отозваны':'Характеристики записаны. Связанные аналоги требуют повторной проверки.');data.reload();
  }finally{lock.current=false;}
 }
 return <div className="card stack" style={{gap:8}}>
  <button type="button" className="btn ghost small" aria-expanded={opened} onClick={()=>setOpened(x=>!x)}>Технические характеристики и комплектность {opened?'▴':'▾'}</button>
  {opened&&<>
   <span className="note">Заполняйте только известные параметры по проверенному источнику. Это не подтверждение применимости по VIN. Сохранение отдельно от цены и остатков.</span>
   {identityDirty&&<div className="banner warn">Сначала сохраните основные изменения товара и откройте его заново. Иначе характеристики могут относиться к другой детали.</div>}
   {message&&<span className="note" role="status">{message}</span>}
   {!data.data?<><Loading error={data.error}/>{data.error&&<button className="btn ghost small" onClick={data.reload}>Повторить загрузку</button>}</>:!draft?<><span className="note">{data.data.item?.attributes?'Есть технические сведения':'Характеристики неизвестны или отозваны'}</span><button className="btn ghost small" disabled={identityDirty} onClick={loadDraft}>Заполнить / проверить сведения</button></>:<>
    {stale&&<div className="banner warn">Ревизия изменилась. Старый черновик нельзя сохранить. Сверьте данные с актуальной карточкой.</div>}
    <fieldset disabled={busy||identityDirty||stale||!data.data} style={{border:0,padding:0,margin:0,minWidth:0}}>
     <div className="grid2">
      <Field label="Напряжения, В" hint="Через точку с запятой: 12; 24"><input className="field" value={draft.voltages} onChange={e=>change('voltages',e.target.value)}/></Field>
      <Field label="Количество контактов"><input className="field" inputMode="numeric" value={draft.contactCount} onChange={e=>change('contactCount',e.target.value)}/></Field>
      <Field label="Подключение"><select className="field" value={draft.connection} onChange={e=>change('connection',e.target.value)}><option value="">Неизвестно</option>{Object.entries(technicalConnections).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></Field>
      <Field label="Сторона"><select className="field" value={draft.side} onChange={e=>change('side',e.target.value)}><option value="">Неизвестно</option>{Object.entries(technicalSides).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></Field>
      {([['lengthMm','Длина, мм'],['widthMm','Ширина, мм'],['heightMm','Высота, мм'],['mountingPitchMm','Межосевое расстояние, мм']] as const).map(([key,label])=><Field key={key} label={label}><input className="field" inputMode="decimal" value={draft[key]} onChange={e=>change(key,e.target.value)}/></Field>)}
     </div>
     {([['connectorType','Тип разъёма'],['standard','Стандарт'],['mounting','Крепление'],['matingConnector','Ответный разъём'],['notes','Примечание']] as const).map(([key,label])=><Field key={key} label={label}><input className="field" maxLength={technicalTextLimits[key]} value={draft[key]} onChange={e=>change(key,e.target.value)}/></Field>)}
     <Field label="В комплекте" hint="Один элемент на строку"><textarea className="field" value={draft.includedItems} onChange={e=>change('includedItems',e.target.value)}/></Field>
     <Field label="Не входит в комплект" hint="Один элемент на строку"><textarea className="field" value={draft.excludedItems} onChange={e=>change('excludedItems',e.target.value)}/></Field>
     <Field label="Источник сверки / причина отзыва"><textarea className="field" maxLength={500} value={draft.sourceNote} onChange={e=>change('sourceNote',e.target.value)}/></Field>
    </fieldset>
    {error&&<div className="banner warn" role="alert">{error}</div>}
    <div className="row">
     <button className="btn small" disabled={busy||identityDirty||stale||!data.data} onClick={()=>save()}>Сохранить характеристики</button>
     <button className="btn ghost small" disabled={busy||identityDirty||stale||!data.data||!data.data.item?.attributes} onClick={()=>save(true)}>Отозвать сведения</button>
     <button className="btn ghost small" disabled={busy} onClick={()=>{if(confirm('Отбросить черновик и загрузить актуальные данные?')){setDraft(null);setError('');data.reload();}}}>Обновить с сервера</button>
    </div>
   </>}
  </>}
 </div>;
}

/** Internal procurement mapping: supplier SKUs never appear in public product cards. */
function FitmentEditor({productId}:{productId:string}){
  const [original,setOriginal]=useState(false);
  const [kind,setKind]=useState('vehicle'),[id,setId]=useState(''),[evidence,setEvidence]=useState('');
  const [preview,setPreview]=useState<any>(null);
  const {busy,run}=useAction();
  async function submit(action:'preview'|'confirm'|'remove'){
    const result=await run(()=>post('/api/admin/shop/fitments',{
      action,original,target:{kind,id:id.trim()},productIds:[productId],
      ...(action==='preview'?{}:{revision:preview.revision,evidence:evidence.trim()})
    }),action==='preview'?null:'Применяемость обновлена');
    setPreview(action==='preview'?result:null);
    if(action!=='preview')setEvidence('');
  }
  return <details className="card">
    <summary>Применяемость по карточке техники</summary>
    <p className="note">Сначала сохраните товар. Сверяйте комплектацию и артикул по документации производителя.</p>
    <select className="field" disabled={busy} value={kind} onChange={e=>{setKind(e.target.value);setPreview(null);}}>
      <option value="vehicle">Автомобиль</option><option value="trailer">Прицеп</option>
    </select>
    <input className="field" disabled={busy} placeholder="ID карточки техники" value={id} onChange={e=>{setId(e.target.value);setPreview(null);}}/>
    <label><input type="checkbox" checked={original} disabled={busy} onChange={e=>{setOriginal(e.target.checked);setPreview(null);}}/> Заводской номер именно этой техники</label>
    <p className="note">Отмечайте только оригинал. По нему магазин запросит цены и замены.</p>
    <button className="btn small ghost" type="button" disabled={busy||!id.trim()} onClick={()=>submit('preview')}>Сверить карточки</button>
    {preview&&<>
      <b>{preview.vehicle} · {preview.vinEnd?'VIN …'+preview.vinEnd:'VIN не указан'}</b>
      <span>{preview.products[0].name} · {preview.products[0].brand} · {preview.products[0].article}</span>
      <span>{preview.current.length?(preview.current[0].is_original?'Оригинал · ':'Подтверждено · ')+preview.current[0].evidence:'Ещё не подтверждено'}</span>
      <input className="field" value={evidence} maxLength={400} placeholder="Источник сверки или причина отмены" onChange={e=>setEvidence(e.target.value)}/>
      <button className="btn small" type="button" disabled={busy||evidence.trim().length<3} onClick={()=>submit('confirm')}>Подтверждаю точную совместимость</button>
      {!!preview.current.length&&<button className="btn ghost small" type="button" disabled={busy||evidence.trim().length<3} onClick={()=>submit('remove')}>Снять подтверждение</button>}
    </>}
  </details>;
}
function SupplierMapping({ productId }: { productId: string }) {
  const ref = useShopPrivateLoad<any>(() => get(`/api/admin/shop/products/${productId}/supplier`), [productId]);
  const { busy, run } = useAction();
  const [form, setForm] = useState({
    article: '', brand: '', sourceNote: '', verified: false,
  });
  useEffect(() => {
    if (!ref.data) return;
    setForm({
      article: ref.data.article ?? '', brand: ref.data.brand ?? '',
      sourceNote: ref.data.sourceNote ?? '', verified: !!ref.data.verified,
    });
  }, [ref.data?.updatedAt, productId]); // eslint-disable-line
  const set = (key: keyof typeof form, value: string | boolean) => setForm((v) => ({ ...v, [key]: value }));
  if (!ref.data) return <div className="stack">
    <Loading error={ref.error}/>
    {ref.error&&<button className="btn ghost small" onClick={ref.reload}>Повторить получение артикула поставщика</button>}
  </div>;
  return <div className="card stack" style={{ gap: 8 }}>
    <b>Артикул поставщика</b>
    <span className="note">Внутренняя закупка. Покупатель эти поля не видит. API поставщика ещё не подключён.</span>
    <div className="grid2">
      <Field label="Номер по каталогу поставщика"><input className="field" value={form.article} maxLength={100}
        onChange={(e) => set('article', e.target.value)} placeholder="Номер по прайсу поставщика" /></Field>
      <Field label="Марка по каталогу поставщика"><input className="field" value={form.brand} maxLength={80}
        onChange={(e) => set('brand', e.target.value)} placeholder="Производитель" /></Field>
    </div>
    <Field label="Источник сверки"><input className="field" value={form.sourceNote} maxLength={500}
      onChange={(e) => set('sourceNote', e.target.value)} placeholder="Ссылка/название каталога или документа" /></Field>
    <label className="agree"><input type="checkbox" checked={form.verified}
      onChange={(e) => set('verified', e.target.checked)} />
      <span>Артикул проверен по указанному источнику. Применяемость по VIN проверяется отдельно.</span>
    </label>
    <div className="row">
      <button type="button" className="btn ghost small"
        disabled={busy || form.article.trim().length < 2 || (form.verified && form.sourceNote.trim().length < 3)}
        onClick={async () => {
          const saved = await run(() => put(`/api/admin/shop/products/${productId}/supplier`, {
            article: form.article, brand: form.brand || null, sourceNote: form.sourceNote || null,
            verified: form.verified,
          }), 'Внутренний артикул сохранён');
          if (saved) ref.reload();
        }}>Сохранить артикул поставщика</button>
      {ref.data.article && <button type="button" className="btn ghost small" disabled={busy}
        onClick={async () => {
          if (!confirm('Удалить привязку артикула поставщика?')) return;
          if (await run(() => del(`/api/admin/shop/products/${productId}/supplier`), 'Привязка удалена')) ref.reload();
        }}>Удалить привязку</button>}
    </div>
  </div>;
}

const NEXT: Record<string, [string, string][]> = {
  new: [['confirmed', 'Подтвердить']], confirmed: [['ready', 'Собран — ждёт'], ['shipped', 'Отправлен']],
  ready: [['shipped', 'Отправлен'], ['done', 'Получен']], shipped: [['done', 'Получен']],
};

function CourierAssign({order,onDone}:{order:any;onDone:()=>void}){
  const [opened,setOpened]=useState(false);
  const [selected,setSelected]=useState('');
  const couriers=useLoad<any[]>(()=>opened?get('/api/admin/couriers'):Promise.resolve([]),[opened]);
  const {busy,run}=useAction();
  if(order.delivery!=='delivery')return null;
  if(order.courierStatus&&order.courierStatus!=='assigned')return <p className="note">
    Доставка курьером · {order.courierStatus==='received'?'Подтверждена получателем':
      order.courierStatus==='code_verified'?'Код проверен — ожидаем подтверждение':
      'В процессе'} · закрытие покупателем отдельно
  </p>;
  return <section className="courier-admin-assign">
    {order.courierStatus==='assigned'&&<p className="note">Курьер назначен. Код доступен только покупателю.</p>}
    {order.status==='ready'&&<button type="button" className="btn ghost small"
      onClick={()=>setOpened(v=>!v)} aria-expanded={opened}>
      {opened?'Скрыть выбор':'Назначить курьера'}
    </button>}
    {opened&&<div className="stack">
      <p className="note">Назначать можно только подготовленные заказы с адресом.
        Сменить назначение можно до начала рейса.</p>
      {!couriers.data?<span className="note">{couriers.error||'Загружаем доступных курьеров…'}</span>
        :couriers.data.length===0?<span className="note">Курьеров пока нет. Создайте отдельный аккаунт с ролью «Курьер» через раздел регистрации администратора.</span>
        :<>
          <label className="stack"><span className="label">Курьер для этой доставки</span>
            <select className="field" value={selected} onChange={e=>setSelected(e.target.value)}>
              <option value="">Выберите курьера</option>
              {couriers.data.map((x:any)=><option key={x.id} value={x.id}>{x.name||'Курьер'} · {x.id.slice(0,8)}</option>)}
            </select>
          </label>
          <button type="button" className="btn small" disabled={busy||!selected}
            onClick={async()=>{
              const saved=await run(()=>post('/api/admin/shop/orders/'+encodeURIComponent(order.id)+'/courier',
                {courierId:selected}),'Курьер назначен');
              if(saved){setOpened(false);onDone();}
            }}>Сохранить назначение</button>
        </>}
    </div>}
  </section>;
}
/** An administrator may rotate a locked or expired code, but cannot view it.
 * A written reason and audit event are mandatory; the buyer sees it privately.
 */
function CourierReceiptRecovery({order,onDone}:{order:any;onDone:()=>void}){
  const [reason,setReason]=useState('');
  const {busy,run}=useAction();
  const expires=order.courierCodeExpiresAt?new Date(order.courierCodeExpiresAt).getTime():NaN;
  const expired=Number.isFinite(expires)&&expires<Date.now();
  if(order.courierStatus!=='arrived'||order.status!=='shipped')return null;
  if((order.courierCodeAttempts??0)<5&&!expired)return null;
  return <section className="card stack" aria-label="Восстановление кода вручения">
    <b>Код вручения {expired?'истёк':'заблокирован'}</b>
    <p className="note">Администратор может выдать новый код после проверки ситуации.
      Сам код показывается только покупателю в истории заказа.</p>
    {(order.courierCodeResets??0)>=3
      ? <p className="note">Лимит восстановления исчерпан — требуется разбирательство.</p>
      : <>
        <label className="stack"><span className="label">Причина восстановления</span>
          <textarea className="field" value={reason} maxLength={500}
            placeholder="Например: код истёк, согласовано с получателем"
            onChange={e=>setReason(e.target.value)}/></label>
        <button type="button" className="btn ghost small" disabled={busy||reason.trim().length<10}
          onClick={async()=>{
            const saved=await run(()=>post('/api/admin/shop/orders/'+encodeURIComponent(order.id)+
              '/courier/reset-receipt',{reason:reason.trim()}),'Код обновлён для получателя');
            if(saved){setReason('');onDone();}
          }}>Выдать новый код получателю</button>
      </>}
  </section>;
}

function AdminShopOrders() {
  const [all, setAll] = useState(false);
  const l = useShopPrivateLoad<any[]>(() => get(`/api/admin/shop/orders${all ? '' : '?status=open'}`), [all], (e) => e.type === 'shop');
  const { busy, run } = useAction();
  const [note, setNote] = useState<Record<string, string>>({});
  if (!l.data) return <div className="stack">
    <Loading error={l.error}/>
    {l.error&&<button className="btn ghost small" onClick={l.reload}>Повторить загрузку заказов</button>}
  </div>;
  const act = async (id: string, status: string, ok: string) => { if (await run(() => post(`/api/admin/shop/orders/${id}/status`, { status, note: note[id] || undefined }), ok)) { setNote({ ...note, [id]: '' }); l.reload(); } };
  return (
    <div className="stack">
      <div className="scroll-x">
        <button className="chip" aria-pressed={!all} onClick={() => setAll(false)}>В работе</button>
        <button className="chip" aria-pressed={all} onClick={() => setAll(true)}>Все</button>
      </div>
      {!l.data.length && <div className="empty">{all ? 'Заказов пока нет' : 'Открытых заказов нет'}</div>}
      {l.data.map((o: any) => (
        <div key={o.id} className={`card ${o.status === 'new' ? 'hi' : ''}`}>
          <div className="between"><b>№{o.number} · {rub(o.total)}</b><span className={`pill ${STATUS_TONE[o.status]}`}>{o.statusName}</span></div>
          <span className="note">{fmtTime(o.createdAt)} · {o.client.name ?? 'Клиент'} · {o.client.phone}</span>
          <span>{o.items.map((i: any) => `${i.name} × ${i.qty}${i.inStock ? '' : ' (под заказ)'}`).join(', ')}</span>
          <span className="note">{DELIVERY[o.delivery]}{o.address ? `: ${o.address}` : ''}{o.orderId ? ' · ' : ''}{o.orderId && <a href={`#/order/${o.orderId}`}>заявка</a>} · {o.payment === 'invoice' ? 'по счёту' : 'оплата при получении'}</span>
          {o.comment && <span className="note">«{o.comment}»</span>}
          {o.adminNote && <span className="note">Клиенту: {o.adminNote}</span>}
          <CourierAssign order={o} onDone={l.reload}/>
          <CourierReceiptRecovery order={o} onDone={l.reload}/>
          {NEXT[o.status] && <>
            <input className="field" placeholder="Сообщение клиенту · по желанию" value={note[o.id] ?? ''} onChange={(e) => setNote({ ...note, [o.id]: e.target.value })} />
            <div className="row">
              {NEXT[o.status].filter(([s])=>!o.courierStatus||!['done','shipped'].includes(s))
                .map(([s, n]) => <button key={s} className="btn small" disabled={busy}
                  onClick={() => act(o.id, s, n)}>{n}</button>)}
              {(!o.courierStatus||o.courierStatus==='assigned')&&
                <button className="btn ghost small" disabled={busy}
                  onClick={() => act(o.id, 'cancelled', 'Заказ отменён, товар вернулся на склад')}>Отменить</button>}
            </div>
          </>}
        </div>
      ))}
    </div>
  );
}
