export type AccountingRow = {
  source:string; number:string; date:string; kind:'receipt'|'refund'|'invoice';
  method:string; amount:string; settled:string|null; document:string|null;
};
export function bankEntry(row:AccountingRow) {
  return row.method==='invoice' && row.kind!=='invoice' && !!row.settled;
}
export function net(rows:AccountingRow[]) {
  return rows.reduce((value,r)=>r.kind==='invoice'?value:
    value+(r.kind==='refund'?-1n:1n)*BigInt(r.amount),0n).toString();
}
const methodLabels:Record<string,string>={invoice:'По счёту',cash:'Наличные',online:'Онлайн',other:'Прочее'};
export function reportCsv(rows:AccountingRow[],bankOnly:boolean) {
  const quote=(s:string)=>'"'+s.replace(/[\r\n\t]/g,' ').replace(/^\s*[=+@-]/,"'$&").replace(/"/g,'""')+'"';
  const lines=[['Номер','Дата записи UTC','Операция','Способ','Сумма, коп.','Сверено по выписке','Дата банка UTC']];
  for(const r of rows){
    if(bankOnly&&!bankEntry(r))continue;
    lines.push([r.number,new Date(r.date).toISOString(),
      r.kind==='invoice'?'Счёт':r.kind==='receipt'?'Поступление':'Возврат',
      methodLabels[r.method]??'Не определён',r.amount,bankEntry(r)?'Да':'Нет',
      bankEntry(r)?new Date(r.settled!).toISOString():'']);
  }
  return '\uFEFF'+lines.map(line=>line.map(quote).join(';')).join('\r\n')+'\r\n';
}
