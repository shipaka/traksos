// Shared between the storefront, reviewed references and their offline index.
// A colloquial search term is a hint, not an analogue or fitment claim.
export const TRAILER_TRANSFER_CABLE_LABEL = 'Перекидной кабель';
const colloquialCable = /^(?:перекидка|перекидку|перекидки|перекидкой)$/u;
const cableModifier = /^перекидн[а-я]*$/u;
const cableNoun = /^кабел(?:ь|я|ю|ем|е|и|ей)$/u;
export function isTrailerTransferCable(words: readonly string[]): boolean {
  return !words.some(w => /^(?:шланг|пневмо|воздушн|розетк|либо|или|не$)/u.test(w))
    && (words.some(w => colloquialCable.test(w)) ||
      (words.some(w => cableModifier.test(w)) && words.some(w => cableNoun.test(w))));
}
// Keep a possible VIN out of storefront query URLs/caches. A garage lookup
// can use a vehicle already authorized by the existing garage endpoint.
export const shopSearchContainsVin=(query:string)=>/\b[A-HJ-NPR-Z0-9]{17}\b/i.test(query);
export function shopSearchPlan(query: string):{terms:string[];requiredCategory:string|null;nameTerms?:string[];anyNameTerms?:string[];blockedNameTerms?:string[];categories?:string[];requiresClarification?:boolean} {
  const jargon=resolveTruckShopJargon(query);
  if(jargon?.kind==='clarify')return {terms:[],requiredCategory:null,requiresClarification:true};
  if(jargon?.kind==='match')return {terms:jargon.rest,requiredCategory:null,nameTerms:jargon.nameTerms,anyNameTerms:jargon.anyNameTerms,blockedNameTerms:jargon.blockedNameTerms,categories:jargon.categories};
  const tokens = query.trim().slice(0, 100).split(/\s+/).filter(Boolean).slice(0, 8);
  const cleaned = tokens.map(w=>w.toLocaleLowerCase('ru-RU').replace(/[,.!?;:]+$/u,''));
  if (!isTrailerTransferCable(cleaned)) return { terms: tokens, requiredCategory: null };
  // Match inflected names in both indexes, but require a true cable category
  // so a socket mentioning a related cable does not become a cable result.
  const rest = tokens.filter((_,i)=>!colloquialCable.test(cleaned[i]) &&
    !cableModifier.test(cleaned[i]) && !cableNoun.test(cleaned[i]));
  return { terms: ['перекидн','кабел',...rest], requiredCategory: 'cable' as const };
}

export const SHOP_JARGON_CHOICES = {
  switch: [
    {label:'Выключатель стоп-сигнала',query:'лягушка стоп'},
    {label:'Выключатель заднего хода',query:'лягушка заднего хода'},
  ],
  pump: [
    {label:'Водяной насос охлаждения',query:'помпа охлаждения'},
    {label:'Ручной насос подкачки топлива',query:'помпа ручной подкачки топлива'},
  ],
  dryer: [
    {label:'Осушитель пневмосистемы в сборе',query:'осушитель пневматики в сборе'},
    {label:'Картридж осушителя пневмосистемы',query:'картридж осушителя пневматики'},
    {label:'Осушитель кондиционера',query:'осушитель кондиционера'},
  ],
  breather: [
    {label:'Сапун двигателя',query:'сапун двигателя'},
    {label:'Сапун коробки передач',query:'сапун кпп'},
    {label:'Сапун моста или редуктора',query:'сапун моста'},
  ],
  airbag: [
    {label:'Пневмоподушка кабины',query:'пневмоподушка кабины'},
    {label:'Пневмоподушка подвески',query:'пневмоподушка подвески'},
  ],
  ratchet: [
    {label:'Регулировочный рычаг тормоза',query:'трещотка тормоза'},
    {label:'Ключ-трещотка',query:'ключ трещотка'},
  ],
} as const;
const pump=/^помп(?:а|у|ы|ой|е)?$/u;
const dryer=/^осушител(?:ь|я|ю|ем|е|и|ей)$/u;
const breather=/^сапун(?:а|ы|ов|ом|у)?$/u;
const cooling=/^(?:водян|охлажд|антифриз)/u;
const fuel=/^топлив/u;
const manualPrimer=/^(?:подкач|ручн)/u;
const air=/^(?:пневм|воздух)/u;
const aircon=/^кондиц/u;
const cartridge=/^(?:картридж|патрон|фильтр)/u;
const complete=/^(?:сборе|целиком)$/u;
const engine=/^(?:двигател|мотор)/u;
const gearbox=/^(?:кпп$|коробк|трансмисси)/u;
const axle=/^(?:мост|редуктор)/u;
const frog=/^лягуш(?:ка|ку|ки|кой|ек|кам|ками|ках)$/u;
const ratchet=/^трещ[ое]т(?:ка|ку|ки|кой|ок)$/u;
const spring=/^пневмоподуш(?:ка|ку|ки|кой|ек)$/u;
const actuator=/^энергач(?:а|и|ей|ом|у)?$/u;
const brake=/^тормоз/u;
const stop=/^стоп(?:ов|ы|а|сигнал[а-я]*)?$/u;
const reverse=/^(?:задн[а-я]*|задня[яю])$/u;
const tool=/^(?:ключ[а-я]*|инструмент[а-я]*)$/u;
const airCab=/^кабин/u;
const airSusp=/^подвеск/u;
const contextual=/^(?:ищу|найди|нужна|нужен|нужно|купить|на|для|от|с|со|в|под)$/u;
const both=/^(?:не|или|либо|кроме|любой)$/u;
export type TruckShopJargonKey='stop-lamp-switch'|'reverse-lamp-switch'|'brake-slack-adjuster'|'ratchet-tool'|'spring-brake-actuator'|'air-spring'
  |'coolant-pump'|'fuel-primer'|'air-dryer-unit'|'air-dryer-cartridge'|'ac-receiver-drier'
  |'engine-breather'|'gearbox-breather'|'axle-breather';
type TruckMatch={kind:'match';key:TruckShopJargonKey;label:string;canonicalQuery:string;nameTerms:string[];anyNameTerms?:string[];blockedNameTerms?:string[];categories:string[];rest:string[]};
type TruckClarification={kind:'clarify';message:string;choices:readonly {label:string;query:string}[]};
export function resolveTruckShopJargon(query:string):TruckMatch|TruckClarification|null{
  if(query.length>120)return null;
  const words=query.toLowerCase().replace(/ё/g,'е').match(/[а-яa-z0-9]+/gu)??[];
  const seen=(r:RegExp)=>words.some(w=>r.test(w));
  const hasFrog=seen(frog),hasRatchet=seen(ratchet),hasSpring=seen(spring),hasActuator=seen(actuator);
  const clarify=(message:string,choices:TruckClarification['choices']=[]):TruckClarification=>({kind:'clarify',message,choices});
  const hasPump=seen(pump),hasDryer=seen(dryer),hasBreather=seen(breather);
  const familyCount=[hasFrog,hasRatchet,hasSpring,hasActuator,hasPump,hasDryer,hasBreather].filter(Boolean).length;
  if(!familyCount)return null;
  if(seen(both)||isTrailerTransferCable(words)||familyCount!==1)
    return clarify('Уточните, какую одну деталь ищете.');
  const match=(key:TruckShopJargonKey,label:string,canonicalQuery:string,nameTerms:string[],categories:string[],used:RegExp,anyNameTerms?:string[],blockedNameTerms?:string[]):TruckMatch=>({
    kind:'match',key,label,canonicalQuery,nameTerms,anyNameTerms,blockedNameTerms,categories,
    rest:words.filter(w=>!used.test(w)&&!contextual.test(w)).slice(0,6),
  });
  if(hasPump){
    const forCooling=seen(cooling),forFuel=seen(fuel)&&seen(manualPrimer);
    if(forCooling===forFuel||forCooling&&seen(fuel))
      return clarify('Какая помпа нужна: водяная для охлаждения или ручная подкачка топлива? Для другой детали уточните систему.',SHOP_JARGON_CHOICES.pump);
    return forCooling?
      match('coolant-pump','Водяной насос охлаждения','помпа охлаждения',['насос'],['cooling','engine'],
        /^(?:помп|водян|охлажд|антифриз|насос)/u,['водян','охлажд'],['ремкомплект','прокладк','шкив']):
      match('fuel-primer','Ручной насос подкачки топлива','помпа ручной подкачки топлива',['насос','подкач'],['fuel'],
        /^(?:помп|ручн|подкач|топлив|насос)/u,['ручн'],['ремкомплект']);
  }
  if(hasDryer){
    const forAir=seen(air),forAc=seen(aircon),isCartridge=seen(cartridge),isComplete=seen(complete);
    if(forAc&&!forAir&&!isCartridge&&!isComplete)
      return match('ac-receiver-drier','Осушитель кондиционера','осушитель кондиционера',['осушител'],['cabin','cooling'],
        /^(?:осушител|кондиц|ресивер)/u,['кондиц','ресивер'],['ремкомплект']);
    if(!forAc&&forAir&&isCartridge&&!isComplete)
      return match('air-dryer-cartridge','Картридж осушителя пневмосистемы','картридж осушителя пневматики',['осушител'],['air','trailer_air','filtration','brakes'],
        /^(?:осушител|пневм|воздух|картридж|патрон|фильтр)/u,['картридж','патрон','фильтр'],['корпус','прокладк']);
    if(!forAc&&forAir&&isComplete&&!isCartridge)
      return match('air-dryer-unit','Осушитель пневмосистемы в сборе','осушитель пневматики в сборе',['осушител'],['air','trailer_air','brakes'],
        /^(?:осушител|пневм|воздух|сборе$|целиком$)/u,undefined,['картридж','фильтр осушител','патрон','корпус','ремкомплект']);
    return clarify('Какой осушитель нужен: пневматический узел в сборе, его картридж или осушитель кондиционера?',SHOP_JARGON_CHOICES.dryer);
  }
  if(hasBreather){
    if([seen(engine),seen(gearbox),seen(axle)].filter(Boolean).length!==1)
      return clarify('Где установлен сапун: двигатель, коробка передач или мост/редуктор?',SHOP_JARGON_CHOICES.breather);
    if(seen(engine))return match('engine-breather','Сапун двигателя','сапун двигателя',['сапун'],['engine'],/^(?:сапун|двигател|мотор|картер)/u);
    if(seen(gearbox))return match('gearbox-breather','Сапун коробки передач','сапун кпп',['сапун'],['transmission'],
      /^(?:сапун|кпп$|коробк|передач|трансмисси|картер)/u);
    return match('axle-breather','Сапун моста или редуктора','сапун моста',['сапун'],['drivetrain','trailer_axles'],
      /^(?:сапун|мост|редуктор|картер)/u);
  }
  if(hasFrog){
    const forStop=seen(stop)||seen(brake),forReverse=seen(reverse)&&seen(/^ход[ауе]?$/u);
    if(forStop===forReverse)return clarify('Какая «лягушка» нужна: на стоп-сигнал, на задний ход или другая? Если другая, укажите, где она стоит.',SHOP_JARGON_CHOICES.switch);
    return forStop?match('stop-lamp-switch','Выключатель стоп-сигнала','лягушка стоп',['выключател'],['brakes','electric','sensors','light','trailer_brakes','trailer_lights'],
      /^(?:лягуш|стоп|сигнал|тормоз)/u,['стоп','торможен']):
      match('reverse-lamp-switch','Выключатель заднего хода','лягушка заднего хода',['выключател','задн','ход'],['electric','sensors','transmission','light','trailer_lights'],
      /^(?:лягуш|задн|ход|сигнал|свет)/u);
  }
  if(hasRatchet){
    if(seen(brake)===seen(tool))return clarify('Какая «трещотка» нужна: тормозной рычаг или инструмент?',SHOP_JARGON_CHOICES.ratchet);
    return seen(brake)?match('brake-slack-adjuster','Регулировочный рычаг тормоза','трещотка тормоза',['рычаг','регулировоч'],['brakes','trailer_brakes'],
      /^(?:трещ[ое]т|тормоз|рычаг|регулировоч)/u):
      match('ratchet-tool','Ключ-трещотка','ключ трещотка',['ключ','трещ'],['tools'],
      /^(?:трещ[ое]т|ключ|инструмент)/u);
  }
  if(hasActuator)return match('spring-brake-actuator','Энергоаккумулятор тормоза','энергач',['энергоаккумулятор'],['brakes','trailer_brakes'],/^(?:энергач|тормоз)/u);
  // A bare air bag can belong to a cab, axle or trailer. Never infer the location.
  if(seen(airCab)===seen(airSusp))return clarify('Пневмоподушка нужна для кабины или для подвески? Уточните место установки.',SHOP_JARGON_CHOICES.airbag);
  return seen(airCab)?match('air-spring','Пневморессора кабины','пневмоподушка кабины',['кабин'],['cabin','suspension'],
    /^(?:пневмоподуш|кабин)/u,['пневморессор','пневмоподуш','пневмобаллон']):
    match('air-spring','Пневморессора подвески','пневмоподушка подвески',['подвеск'],['suspension','trailer_suspension'],
    /^(?:пневмоподуш|подвеск)/u,['пневморессор','пневмоподуш','пневмобаллон']);
}

// Additional reviewed pure catalog reference rules shared by server and browser.
/** Explicit incompatible scope, NOT a make/model or fitment algorithm.
 * Do not block a truck's passenger seat or a data/CAN bus. A mixed label that
 * explicitly includes a bus or passenger car must be reviewed separately.
 * Keep these expressions in sync with zz_20261226_shop_reference_admission.sql. */
const word='A-Za-zА-Яа-яЁё0-9_';
const nonFreightTerms=[
  '(?:автобус|микроавтобус|электробус)[а-яё]*',
  'легковуш[а-яё]*',
  'легков(?:ой|ого|ому|ым|ом|ая|ую|ые|ых|ыми)[ \\t-]+(?:автомобил[а-яё]*|машин[а-яё]*|авто)',
  'бронетехник[а-яё]*',
  'военн(?:ый|ого|ому|ым|ом|ая|ую|ые|ых|ыми)[ \\t-]+(?:автомобил|машин|грузовик|техник)[а-яё]*',
  '(?:passenger[ -]+(?:cars?|vehicles?|bus(?:es)?)|city[ -]+bus(?:es)?|coach[ -]+bus(?:es)?|bus[ -]+chassis|for[ -]+bus(?:es)?|bus[ -]+only|military[ -]+vehicles?)',
].join('|');
const explicitNonFreight=new RegExp('(^|[^'+word+'])(?:'+nonFreightTerms+')($|[^'+word+'])','i');

export type ShopReferenceText={brand:string;article:string;name:string;searchTerms?:string|null};
export type CatalogAdmissionReason='catalog_vin_like'|'catalog_nonfreight_scope';

// Only explicit VIN/ВИН labels admit spaced free-text VIN detection. The
// fixed length and final four numeric characters avoid joining ordinary words.
const labeledVin=/(^|[^A-Za-zА-Яа-яЁё0-9_])(?:VIN|ВИН)(?:[ \t]*[:=#-][ \t]*|[ \t]+)(?:[A-HJ-NPR-Z0-9][ ._/-]*){13}(?:[0-9][ ._/-]*){3}[0-9]($|[^A-Za-z0-9_])/i;
const containsExplicitVin=(value:string)=>shopSearchContainsVin(value)||labeledVin.test(value);
export function catalogArticleContainsVin(value:string){
  // Article is an exact identifier; compact only this field as the existing
  // archive does, not arbitrary title / alias text.
  return containsExplicitVin(value)||shopSearchContainsVin(value.replace(/[\s._/-]/g,''));
}
export function catalogQueryContainsVin(value:string){
  if(containsExplicitVin(value))return true;
  // A raw formatted identifier, not arbitrary title text such as
  // "brake pad 123456789". This branch needs a mixed alphanumeric segment.
  const chunks=value.split(/[\s._/-]+/).filter(Boolean);
  const compact=chunks.join('');
  if(chunks.length<2||compact.length!==17||!shopSearchContainsVin(compact)||!/[0-9]{4}$/.test(compact))return false;
  const numericChunks=chunks.filter(c=>/[0-9]/.test(c)).length;
  // Do not mistake a title followed by one ordinary part number for a
  // segmented VIN. Accept an explicitly segmented number, or the usual
  // three-character manufacturer prefix + remaining identifier.
  return numericChunks>=2||(chunks.length===2&&chunks[0]!.length===3);

}
export function catalogAdmissionReason(row:ShopReferenceText):CatalogAdmissionReason|null{
  const {brand,article,name,searchTerms=''}=row;
  const text=[brand,name,searchTerms??''];
  if(catalogArticleContainsVin(article)||text.some(containsExplicitVin))return 'catalog_vin_like';
  if(text.some(x=>explicitNonFreight.test(x)))return 'catalog_nonfreight_scope';
  return null;
}
export function catalogAdmissionMessage(reason:CatalogAdmissionReason):string{
  return reason==='catalog_vin_like'
    ?'Запись содержит VIN-подобное значение. В справочнике должны быть только номера и названия деталей, без идентификаторов машин.'
    :'Запись явно относится к легковому автомобилю, автобусу, военной или смешанной технике. Нужен отдельный подтверждённый грузовой вариант.';
}

/** Reviewed reference identity, not a SKU, analog relation or fitment.
 * Preserve the entered brand/article for display and source provenance.
 * Do not transliterate, strip leading zeroes, conflate manufacturers or
 * collapse punctuation other than the existing archive numberKey separators. */
export const referenceDisplayKey=(value:string)=>value.trim().replace(/\s+/g,' ').toLocaleUpperCase('ru-RU');
export const referenceNumberKey=(value:string)=>value.toUpperCase().replace(/[ ._/-]/g,'');
export const referenceCanonicalArticle=(value:string)=>referenceNumberKey(referenceDisplayKey(value));
/** Same exact-number gate as archivePage, but not a promise of availability. */
export function referenceExactQueryNumber(value:string){
  const number=referenceNumberKey(value.trim());
  return /^[A-ZА-Я0-9+]{4,24}$/.test(number)&&/\d{3}/.test(number)?number:null;
}
export const referenceNumberCollisionMessage='Номер уже есть в другом формате у этого производителя. Сверьте обе исходные записи; они не объединяются автоматически.';
