// Pure, reproducible filter/CSV helpers. Admin journal never silently drops
// an invalid filter and returns a much broader set of sensitive audit rows.
export type DiagnosticFilters = {
  category: string; status: string; since: string; until: string; requestId: string;
};
export const diagnosticCategoryLabels = {
  http_server_error: 'Ошибка сервера',
  auth_login_rejected: 'Отказ во входе',
  auth_sms_request_rejected: 'Запрос SMS отклонён',
} as const;
type DiagnosticCategory = keyof typeof diagnosticCategoryLabels;
function isDiagnosticCategory(value: string): value is DiagnosticCategory {
  return Object.prototype.hasOwnProperty.call(diagnosticCategoryLabels, value);
}

const localEventTime = new Intl.DateTimeFormat('ru-RU', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});
export const diagnosticsTimeZone = localEventTime.resolvedOptions().timeZone;
export function formatDiagnosticTime(value: string): string {
  const date = new Date(value);
  const offset = -date.getTimezoneOffset();
  const abs = Math.abs(offset);
  const hours = String(Math.floor(abs / 60)).padStart(2, '0');
  const minutes = String(abs % 60).padStart(2, '0');
  return localEventTime.format(date) + ' UTC' + (offset < 0 ? '−' : '+') + hours + ':' + minutes;
}
const canonicalId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function diagnosticsQuery(filters: DiagnosticFilters): string {
  const {category,status,since,until,requestId} = filters;
  if (category && !isDiagnosticCategory(category)) throw new Error('Неизвестная категория диагностики');
  if (status && (!/^\d{3}$/.test(status) || Number(status) < 400 || Number(status) > 599))
    throw new Error('HTTP-код должен быть от 400 до 599');
  const start = since ? new Date(since) : null;
  const end = until ? new Date(until) : null;
  if ((start && !Number.isFinite(start.getTime())) ||
      (end && !Number.isFinite(end.getTime())))
    throw new Error('Неверная дата или время в фильтре');
  if (start && end && start.getTime() > end.getTime())
    throw new Error('Дата начала не может быть позже даты окончания');
  const id = requestId.trim();
  if (id && !canonicalId.test(id))
    throw new Error('Код обращения должен быть полным UUID');
  const q = new URLSearchParams({limit:'1000'});
  if (category) q.set('category',category);
  if (status) q.set('status',status);
  if (start) q.set('since',start.toISOString());
  if (end) q.set('until',end.toISOString());
  if (id) q.set('requestId',id);
  return q.toString();
}

// Explicitly protect spreadsheet readers from formula injection; quote line
// breaks and double quotes rather than allowing arbitrary extra CSV rows.
export function diagnosticCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^\s*[=+@-]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g,'""') + '"';
}

export type DiagnosticEntry={request_id:string;occurred_at:string;category:DiagnosticCategory;method:string;path:string;status:number;code:string};
export function parseDiagnosticRows(raw:unknown):DiagnosticEntry[]{
 const fail=()=>{throw new Error('Сервер вернул некорректный формат журнала');};
 if(!raw||typeof raw!=='object'||!Array.isArray((raw as {rows?:unknown}).rows))return fail() as never;
 const rows=(raw as {rows:unknown[]}).rows;
 if(rows.length>1000)return fail() as never;
 return rows.map(item=>{
  if(!item||typeof item!=='object'||Array.isArray(item))return fail() as never;
  const x=item as Record<string,unknown>;
  if(typeof x.request_id!=='string'||!canonicalId.test(x.request_id)||typeof x.occurred_at!=='string'||!Number.isFinite(Date.parse(x.occurred_at))||
    typeof x.category!=='string'||!isDiagnosticCategory(x.category)||
    typeof x.method!=='string'||!x.method.trim()||typeof x.path!=='string'||!x.path.trim()||typeof x.status!=='number'||!Number.isInteger(x.status)||x.status<100||x.status>599||
    typeof x.code!=='string'||!x.code.trim())return fail() as never;
  return {request_id:x.request_id,occurred_at:x.occurred_at,category:x.category,method:x.method,path:x.path,status:x.status,code:x.code};
 });
}
