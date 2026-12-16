// #432 QA24H-15: bounded presentation and read-only reconciliation.
export const WORKS_TEXT_MAX=2000;
export const CONTEST_TEXT_MAX=1000;
export function validOrderFeedback(text:string,max:number,min=5){
  return text.trim().length>=min&&text.length<=max;
}
export function findOpenOrderTicket(rows:any[],orderId:string){
  return rows.find(row=>row?.order_id===orderId&&row.status==='open'&&typeof row.id==='string')??null;
}
export async function readOpenOrderTicket(orderId:string,number:number,read:(page:number)=>Promise<any>){
  if(!Number.isSafeInteger(number)||number<=0)throw Error('Номер заявки не подтверждён');
  let total:number|undefined;
  const seen=new Set<string>();
  for(let page=1;page<=100;page++){
    const result=await read(page);
    if(result?.page!==page||result.status!=='open'||result.pageSize!==30||!Array.isArray(result.items)||!Number.isSafeInteger(result.total)||result.total<0)throw Error('Ответ поддержки не подтверждён');
    if((total!==undefined&&result.total!==total)||result.items.length!==Math.min(30,Math.max(0,result.total-(page-1)*30)))
      throw Error('Список обращений изменился или загружен не полностью');
    total=result.total;
    for(const row of result.items){
      if(!row||typeof row.id!=='string'||!row.id.trim()||seen.has(row.id)||row.status!=='open'||
        (row.order_id!==null&&(typeof row.order_id!=='string'||!row.order_id.trim())))
        throw Error('Ответ поддержки не подтверждён');
      seen.add(row.id);
    }
    const ticket=findOpenOrderTicket(result.items,orderId);
    if(ticket)return ticket;
    if(page*result.pageSize>=result.total)return null;
  }
  throw Error('Не удалось проверить все обращения');
}
export function hasApprovedTow(rows:any[]){
  return rows.some(r=>r?.target_kind==='tow'&&r.status==='approved');
}
export function paymentDate(iso:unknown){
  if(typeof iso!=='string'||!Number.isFinite(Date.parse(iso)))return null;
  return new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'}).format(new Date(iso))+' МСК';
}
