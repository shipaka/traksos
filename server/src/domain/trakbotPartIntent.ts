import { isTrailerTransferCable, resolveTruckShopJargon, TRAILER_TRANSFER_CABLE_LABEL, type TruckShopJargonKey } from './shopSearchTerms.ts';
// Parses a bounded shopper phrase. Results are search hints, never fitment or stock evidence.
const MAX_QUERY = 240;
const MAKES: Readonly<Record<string, readonly string[]>> = {
  Scania: ['scania','скания','сканию','скании','скание'],
  Mercedes: ['mercedes','мерседес','мерседесе','мерс','мерсе','actros','актрос','актросе'],
  Volvo: ['volvo','вольво'], MAN: ['man','ман','мане'], МАЗ: ['маз','мазе','маза'],
  КамАЗ: ['камаз','камазе','камаза'], Renault: ['renault','рено'],
  Iveco: ['iveco','ивеко'], DAF: ['daf','даф','дафе'],
};
const NAMES = [
  { id: 'speed-sensor', label: 'Датчик скорости', patterns: [['датчик','скорости']] },
  { id: 'abs-sensor', label: 'Датчик ABS', patterns: [['датчик','абс'],['датчик','abs']] },
  { id: 'air-pressure-sensor', label: 'Датчик давления воздуха', patterns: [['датчик','давления','воздуха']] },
  { id: 'oil-pressure-sensor', label: 'Датчик давления масла', patterns: [['датчик','давления','масла']] },
  { id: 'air-filter', label: 'Воздушный фильтр', patterns: [['воздушный','фильтр'],['фильтр','воздуха']] },
  { id: 'fuel-filter', label: 'Топливный фильтр', patterns: [['топливный','фильтр'],['фильтр','топлива']] },
  { id: 'oil-filter', label: 'Масляный фильтр', patterns: [['масляный','фильтр'],['фильтр','масла']] },
  { id: 'trailer-socket', label: 'Розетка прицепа', patterns: [['розетка','прицепа'],['розетка','прицеп']] },
] as const;
type Part = (typeof NAMES)[number];
export type TrakBotPartIntent =
  | { kind: 'part-name'; category: Part['id']|'trailer-transfer-cable'|TruckShopJargonKey; label: string; searchQuery?:string; make: string | null }
  | { kind: 'article'; article: string; make: string | null }
  | { kind: 'clarify'; field: 'part'|'vehicle'|'article'; message: string }
  | { kind: 'unrecognized' };

function oneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length,b.length)<5 || Math.abs(a.length-b.length)>1) return false;
  if (a.length>b.length) [a,b]=[b,a];
  let i=0;
  while(i<a.length && a[i]===b[i]) i++;
  if (a.length!==b.length) return a.slice(i)===b.slice(i+1);
  return a.slice(i+1)===b.slice(i+1) ||
    (a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2));
}

const articleLabel = /(?:^|[\s,;])(?:артикул|номер\s+детали|oem)\s*[:№]?\s*([A-Za-z0-9][A-Za-z0-9._/-]{2,39})(?=$|[\s,;!?])/gi;
const clarify = (field: 'part'|'vehicle'|'article', message:string):TrakBotPartIntent => ({kind:'clarify',field,message});

export function parseTrakBotPartIntent(raw: string): TrakBotPartIntent {
  if (typeof raw!=='string' || raw.length>MAX_QUERY) return {kind:'unrecognized'};
  const input=raw.trim().normalize('NFC');
  const words: string[]=input.toLowerCase().replace(/ё/g,'е').match(/[\p{L}\p{N}]+/gu)??[];
  if (!words.length || /https?:\/\/|www\.|[\u0000-\u0008\u000e-\u001f]/i.test(input))
    return {kind:'unrecognized'};
  const articles=[...new Set(Array.from(input.matchAll(articleLabel), item=>item[1]))];
  const makes=Object.entries(MAKES).filter(([, aliases])=>aliases.some(a=>words.includes(a))).map(([make])=>make);
  if (words.some(w=>w==='не' || w==='либо' || w==='или' || w==='любой') && (articles.length || words.some(w=>w==='датчик'||w==='фильтр'||w==='розетка')))
    return clarify('part','Уточните, какую именно деталь ищете.');
  if (makes.length>1) return clarify('vehicle','Для какой машины подбираем деталь?');
  const make=makes[0]??null;
  if (articles.length>1) return clarify('article','Укажите один артикул с маркировки детали.');
  // A 17-character VIN is not an article. Do not copy it into results or request logs.
  if (articles.length===1 && /^[A-HJ-NPR-Z0-9]{17}$/i.test(articles[0]))
    return clarify('article','Укажите артикул детали, а не VIN машины.');
  if (articles.length===1 && /\d/.test(articles[0])) return {kind:'article',article:articles[0],make};
  if (/\bOEM\b|(?:^|\s)артикул(?:\s|[:№]|$)/i.test(input)) return clarify('article','Укажите точный артикул с детали.');
  // Exact species head required; allow one slip only in the descriptive words.
  // This is restricted to shop intent, not the general diagnostic chat.
  const transferCable=isTrailerTransferCable(words);
  const partMatches=NAMES.filter(n=>n.patterns.some(p=>words.some((_,i)=>
    i+p.length<=words.length && p.every((w,j)=>j===0?w===words[i]:oneEdit(w,words[i+j]))
  )));
  const jargon=resolveTruckShopJargon(input);
  if(jargon?.kind==='clarify')return clarify('part',jargon.message);
  if(jargon?.kind==='match'){
    if(transferCable||partMatches.length)return clarify('part','Какую из перечисленных деталей ищете?');
    const brandWords=new Set(makes.flatMap(key=>MAKES[key]));
    return {kind:'part-name',category:jargon.key,label:jargon.label,make,
      searchQuery:[jargon.canonicalQuery,...jargon.rest.filter(w=>!brandWords.has(w))].join(' ')};
  }
  if(transferCable&&partMatches.length===0)
    return {kind:'part-name',category:'trailer-transfer-cable',label:TRAILER_TRANSFER_CABLE_LABEL,make};
  if (partMatches.length>1||transferCable) return clarify('part','Какую из перечисленных деталей ищете?');
  if (partMatches.length===1) {
    const part=partMatches[0];
    return {kind:'part-name',category:part.id,label:part.label,make};
  }
  if (words.some(w=>w==='датчик'||w==='фильтр'||w==='розетка'||w==='деталь'||w.startsWith('перекидк')))
    return clarify('part','Как называется деталь? Если не знаете, укажите, где она стоит, или напишите маркировку.');
  return {kind:'unrecognized'};
}
