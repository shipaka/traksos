// Bounded, curated search vocabulary. Matching a name is not proof of fitment.
// Whole query tokens only: never rewrite a manufacturer's article number.
export type ShopSearchTerm={literal:string;categories?:readonly string[];names?:readonly string[]};
const rules:readonly {words:readonly string[];categories:readonly string[];names:readonly string[]}[]=[
 {words:['перекидка','перекидки','перекидку','перекидкой','перекидной','перекидные','перекидного'],
  categories:['cable'],names:['перекид','спиральный кабель','спиральный провод','соединительный кабель','кабель соединительный','соединительный провод','электроспираль']},
 {words:['фонарь','фонаря','фонари','фонарей','фонарик','фонарики'],
  categories:['light','trailer_lights'],names:['фонар','фонарь']},
 {words:['розетка','розетки','розетку','розеток','розеткой'],
  categories:['socket'],names:['розетк','розеточ']},
 {words:['штекер','штекера','штекеры','штекеров'],
  categories:['plug'],names:['штекер','вилка','вилки','вилку']},
];
export const normalizeShopText=(s:string)=>s.toLowerCase().replace(/ё/g,'е');
export function shopSearchTerms(query:string):ShopSearchTerm[]{
 return normalizeShopText(query.trim().slice(0,100)).split(/\s+/).filter(Boolean).slice(0,8).map(literal=>{
  const rule=rules.find(r=>r.words.includes(literal));
  return rule?{literal,categories:rule.categories,names:rule.names}:{literal};
 });
}
export function matchesShopSearch(terms:ShopSearchTerm[],part:{category:string;name:string;article?:string|null;brand?:string|null;aliases?:string|null}){
 const names=normalizeShopText([part.name,part.aliases].filter(Boolean).join(' '));
 const fields=[names,normalizeShopText(part.article??''),normalizeShopText(part.brand??'')];
 return terms.every(t=>t.categories
  ?t.categories.includes(part.category)&&[t.literal,...(t.names??[])].some(n=>names.includes(n))
  :fields.some(f=>f.includes(t.literal)));
}
