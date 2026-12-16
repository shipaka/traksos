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
export function shopSearchPlan(query: string) {
  const tokens = query.trim().slice(0, 100).split(/\s+/).filter(Boolean).slice(0, 8);
  const cleaned = tokens.map(w=>w.toLocaleLowerCase('ru-RU').replace(/[,.!?;:]+$/u,''));
  if (!isTrailerTransferCable(cleaned)) return { terms: tokens, requiredCategory: null };
  // Match inflected names in both indexes, but require a true cable category
  // so a socket mentioning a related cable does not become a cable result.
  const rest = tokens.filter((_,i)=>!colloquialCable.test(cleaned[i]) &&
    !cableModifier.test(cleaned[i]) && !cableNoun.test(cleaned[i]));
  return { terms: ['перекидн','кабел',...rest], requiredCategory: 'cable' as const };
}
