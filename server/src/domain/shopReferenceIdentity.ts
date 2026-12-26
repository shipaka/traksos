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
