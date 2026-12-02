import {z} from 'zod';

// Category names and manufacturer labels come from the existing shop catalog.
// Exact label matching is intentional: a preference is not an alias registry
// and is never evidence that two manufacturers or parts are equivalent.
export const brandPreferenceLabel=z.string().min(1).max(80)
  .refine(s=>s===s.trim()&&!/[\p{C}]/u.test(s),'Некорректное название производителя');
export const brandPreferenceList=z.array(brandPreferenceLabel).max(12)
  .refine(a=>new Set(a).size===a.length,'Производители не должны повторяться');
export const brandPreferenceCommand=z.object({
  category:z.string().min(1).max(30),
  expectedVersion:z.number().int().min(0).max(2147483646),
  requestId:z.string().uuid(),
  brands:brandPreferenceList,
}).strict();

export type BrandPreferenceCommand=z.infer<typeof brandPreferenceCommand>;
export type BrandPreference={category:string;version:number;brands:string[]};

export function brandPreferenceRank(category:string,brand:string|null,preference:BrandPreference):number|null{
  if(category!==preference.category||brand===null)return null;
  const rank=preference.brands.indexOf(brand);
  return rank<0?null:rank+1;
}

/** Compose before the existing stable ORDER BY, never as a WHERE condition.
 * Values are bound parameters; existing category/search constraints and the
 * total count are unaffected. Caller keeps its original tie-break and LIMIT.
 * Only use for an explicit, authorized preference in this request.
 */
export function preferredBrandOrder(preference:BrandPreference,parameters:unknown[]):string|null{
  if(!brandPreferenceList.safeParse(preference.brands).success||
    !preference.brands.length||!preference.category)return null;
  const category=parameters.length+1,brands=category+1;
  parameters.push(preference.category,[...preference.brands]);
  return `case when category=$${category} then coalesce(array_position($${brands}::text[],brand),2147483647) else 2147483647 end`;
}

const categoryKey=z.string().min(1).max(30);
const pageIndex=z.number().int().min(0).max(1000);
export const preferredBrowseInput=z.object({
  category:categoryKey,preferenceVersion:z.number().int().min(0).max(2147483647),
  productPage:pageIndex,referencePage:pageIndex,
}).strict();
export const brandChoiceInput=z.object({
  category:categoryKey,page:pageIndex,query:z.string().max(80),
}).strict();
export type PreferredBrowseInput=z.infer<typeof preferredBrowseInput>;

/** Fixed-size, read-only keyset over the existing personal revision stream. */
export const brandPreferenceHistoryInput=z.object({
  category:categoryKey,beforeVersion:z.number().int().min(1).max(2147483647).nullable(),
}).strict();
