export type Outcome = 'defects_recorded' | 'no_defects_observed' | 'incomplete';
export type Defect = { id: string; component: string; description: string;
  recommendedWork?: string; photoIds: string[] };
export type Observation = { observedAt: string; odometerKm?: number; outcome: Outcome;
  defects: Defect[]; note?: string };
export type Revision = { sheetId: string; ownerId: string; vehicleId: string;
  revision: number; previousRevision: number | null; status: 'draft' | 'confirmed';
  observation: Observation; observedBy: string; changedBy: string; changedAt: string;
  confirmation: { by: string; at: string; note: string } | null };
export type SheetSummary = { id: string; revision: number; status: Revision['status'];
  observed_at: string; changed_at: string };
export type PhotoMeta = { id: string; mime: string; size_bytes: number;
  uploaded_revision: number; created_at: string; in_current_revision: boolean };
export type SheetPage = { items: SheetSummary[]; nextAfter: string | null };
export type HistoryPage = { latestRevision: number; items: Revision[]; nextBefore: number | null };
export type PhotoPage = { items: PhotoMeta[]; latestRevision: number };
export type MutationResult = { item: Revision; replayed: boolean };
export type WriteRequest = Readonly<{ method: 'POST' | 'PUT'; path: string; body: string }>;

export const outcomeLabels: Record<Outcome,string> = {
  defects_recorded:'Обнаружены дефекты', no_defects_observed:'Дефекты не обнаружены при осмотре',
  incomplete:'Осмотр не завершён',
};
export const statusLabels = { draft:'Черновик', confirmed:'Подтверждена' } as const;

export function sheetRoot(vehicleId: string) {
  return '/api/fleet/vehicles/' + encodeURIComponent(vehicleId) + '/defect-sheets';
}
export function localDateTime(iso: string) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (v:number) => String(v).padStart(2,'0');
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+
    'T'+pad(d.getHours())+':'+pad(d.getMinutes());
}
export type FormObservation = { observedLocal: string; originalObservedAt?: string;
  odometer: string; outcome: Outcome; defects: Defect[]; note: string };
export function formFrom(observation: Observation): FormObservation {
  return { observedLocal:localDateTime(observation.observedAt), originalObservedAt:observation.observedAt,
    odometer:observation.odometerKm?.toString() ?? '', outcome:observation.outcome,
    defects:observation.defects.map(d=>({...d,photoIds:[...d.photoIds]})), note:observation.note??'' };
}
export function observationFrom(form: FormObservation, now = Date.now()): Observation {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(form.observedLocal))
    throw new Error('Укажите дату и время осмотра');
  const date = new Date(form.observedLocal);
  // Reject normalized impossible dates and nonexistent DST times. Preserve
  // original offset/seconds when an existing observation time is unchanged.
  if (!Number.isFinite(date.getTime()) || localDateTime(date.toISOString())!==form.observedLocal)
    throw new Error('Проверьте дату и время осмотра');
  const observedAt = form.originalObservedAt &&
    localDateTime(form.originalObservedAt)===form.observedLocal ? form.originalObservedAt : date.toISOString();
  if (Date.parse(observedAt)>now) throw new Error('Осмотр не может быть в будущем');
  const odometerKm = form.odometer.trim()==='' ? undefined : Number(form.odometer);
  if (odometerKm!==undefined && (!/^\d+$/.test(form.odometer.trim()) ||
      !Number.isInteger(odometerKm) || odometerKm<0 || odometerKm>100_000_000))
    throw new Error('Проверьте пробег');
  if (form.defects.length>100 || (form.outcome==='defects_recorded' && !form.defects.length) ||
      (form.outcome==='no_defects_observed' && form.defects.length))
    throw new Error('Список дефектов не соответствует результату осмотра');
  const defects=form.defects.map(d=>{
    const component=d.component.trim(), description=d.description.trim(), work=d.recommendedWork?.trim();
    if (!component || component.length>160 || !description || description.length>2000 ||
        (work?.length??0)>2000 || d.photoIds.length>10)
      throw new Error('Заполните компонент и описание каждого дефекта');
    return {id:d.id,component,description,...(work?{recommendedWork:work}:{}),photoIds:[...d.photoIds]};
  });
  if (new Set(defects.flatMap(d=>d.photoIds)).size>30) throw new Error('Не более 30 фото на ведомость');
  const note=form.note.trim();
  if(note.length>2000) throw new Error('Слишком длинное примечание');
  return {observedAt,...(odometerKm===undefined?{}:{odometerKm}),outcome:form.outcome,defects,...(note?{note}:{})};
}
// Snapshot the exact request. Never recreate the UUID or body after an uncertain ACK.
export function makeWrite(method: WriteRequest['method'],path:string,requestId:string,fields:object):WriteRequest {
  return Object.freeze({method,path,body:JSON.stringify({...fields,requestId})});
}
export function uncertainWrite(status: number | undefined) {
  return status===undefined || status===0 || status>=500;
}
