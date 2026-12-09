import type { FormObservation, MutationResult, Revision } from './fleetDefectSheetModel.ts';

export function defectSheetDate(value:string) {
  const d=new Date(value);
  return Number.isFinite(d.getTime()) ? d.toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК' : 'Дата недоступна';
}
export function defectMileageError(raw:string) {
  const s=raw.trim();
  return s!==''&&(!/^\d+$/.test(s)||Number(s)>100_000_000) ? 'Введите целое число от 0 до 100 000 000 без пробелов или оставьте поле пустым.' : '';
}
export function defectDraftChanged(initial:FormObservation,form:FormObservation,note:string,confirmationOnly:boolean) {
  return confirmationOnly ? note.trim()!=='' : JSON.stringify(initial)!==JSON.stringify(form);
}
export function defectReceiptMatches(result:MutationResult|undefined,vehicleId:string,previous:Revision|undefined,confirmationOnly:boolean) {
  const item=result?.item;
  if(!item||typeof result?.replayed!=='boolean'||item.vehicleId!==vehicleId||typeof item.sheetId!=='string'||!item.sheetId||
    item.status!==(confirmationOnly?'confirmed':'draft')||!item.observation||!Array.isArray(item.observation.defects))return false;
  if(previous&&(item.sheetId!==previous.sheetId||item.ownerId!==previous.ownerId||item.previousRevision!==previous.revision))return false;
  if(!previous&&item.previousRevision!==null)return false;
  return item.revision===(previous?previous.revision+1:1)&&
    (confirmationOnly ? !!item.confirmation&&typeof item.confirmation.note==='string' : item.confirmation===null);
}
