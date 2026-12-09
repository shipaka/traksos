import type { FormObservation, MutationResult, Revision, Observation, WriteRequest } from './fleetDefectSheetModel.ts';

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
function observationIdentity(value:Observation|undefined) {
  if(!value||!Array.isArray(value.defects)||!Number.isFinite(Date.parse(value.observedAt))||
    value.defects.some(d=>!d||!Array.isArray(d.photoIds)))return null;
  return JSON.stringify([Date.parse(value.observedAt),value.odometerKm??null,value.outcome,value.note??null,
    value.defects.map(d=>[d.id,d.component,d.description,d.recommendedWork??null,d.photoIds])]);
}
export function defectReceiptMatches(result:MutationResult|undefined,vehicleId:string,previous:Revision|undefined,confirmationOnly:boolean,request:WriteRequest) {
  const item=result?.item;
  if(!item||typeof result?.replayed!=='boolean'||item.vehicleId!==vehicleId||typeof item.sheetId!=='string'||!item.sheetId||
    item.status!==(confirmationOnly?'confirmed':'draft')||!item.observation||!Array.isArray(item.observation.defects))return false;
  if(previous&&(item.sheetId!==previous.sheetId||item.ownerId!==previous.ownerId||item.previousRevision!==previous.revision))return false;
  if(!previous&&item.previousRevision!==null)return false;
  if(item.revision!==(previous?previous.revision+1:1))return false;
  const body=JSON.parse(request.body) as {observation?:Observation;note?:string};
  const expected=observationIdentity(confirmationOnly?previous?.observation:body.observation);
  if(expected===null||observationIdentity(item.observation)!==expected)return false;
  return confirmationOnly ? !!item.confirmation&&item.confirmation.note===body.note : item.confirmation===null;
}
