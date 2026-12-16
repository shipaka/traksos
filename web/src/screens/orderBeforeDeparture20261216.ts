/** View-only summary from the already authorised order detail, not another read. */
export type BeforeDepartureDetail = {
  id?: unknown; you?: unknown; status?: unknown; service?: unknown;
  performer?: {id?: unknown; kind?: unknown} | null;
  unilateralClosure?: {status?: unknown} | null;
  address?: unknown; brand?: unknown; model?: unknown; year?: unknown;
  vehicle?: {brand?: unknown; model?: unknown; year?: unknown} | null;
  description?: unknown;
};

const vinPattern = /\b[A-HJ-NPR-Z0-9]{17}\b/giu;
function summary(value:unknown,limit:number):string {
  if(typeof value!=='string')return '';
  const text=value.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/gu,' ').trim()
    .replace(vinPattern, '[VIN скрыт]');
  const chars=Array.from(text);
  return chars.length>limit?chars.slice(0,limit-1).join('').trimEnd()+'…':text;
}

export function readBeforeDeparture(detail:BeforeDepartureDetail,orderId:string,accountId:string,current:boolean) {
  if(!current||!orderId||!accountId||accountId==='guest'||detail.id!==orderId||detail.you!=='performer'||detail.status!=='accepted'||
    detail.performer?.id!==accountId||detail.performer?.kind!=='master'||
    typeof detail.service!=='string'||!detail.service||['tow','consult'].includes(detail.service)||
    ['pending_client','disputed'].includes(String(detail.unilateralClosure?.status)))return null;
  const year=detail.vehicle?.year??detail.year;
  const vehicle=[summary(detail.vehicle?.brand??detail.brand,40),summary(detail.vehicle?.model??detail.model,50),
    typeof year==='number'&&Number.isInteger(year)&&year>=1900&&year<=2100?String(year):''].filter(Boolean).join(' ');
  return {
    destination:summary(detail.address,180)||'Точный адрес не указан. Уточните его в чате заявки.',
    // site.when/time is a wish, acceptedAt is not arrival, ETA is an estimate.
    time:'Время прибытия не подтверждено.',
    vehicle:vehicle||'Машина не указана.',
    task:summary(detail.description,190)||'Клиент не добавил описание неисправности.',
  };
}
