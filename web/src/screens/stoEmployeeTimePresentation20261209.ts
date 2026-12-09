import {parseStoCorrectionUtc,type StoCorrectionBasis,type StoCorrectionDraftRow} from './stoEmployeeTimeCorrection.ts';
export function stoReadFailure(error:unknown):'denied'|'unavailable'{
  const status=error&&typeof error==='object'&&'status' in error?error.status:undefined;
  return status===401||status===403||status===404?'denied':'unavailable';
}
// Presentation-only validation; canonical command validation remains independent.
export function inspectStoCorrectionDraft(basis:StoCorrectionBasis,draft:readonly StoCorrectionDraftRow[]){
  const errors:Array<{start?:string;end?:string}>=[];
  const intervals:Array<{startMs:number;endMs:number}>=[];
  let previousEnd=basis.allowedFromMs,previousIndex=-1;
  for(let i=0;i<draft.length;i++){
    const row=draft[i],error:{start?:string;end?:string}={};
    let start:number|null=null,end:number|null=null;
    try{start=parseStoCorrectionUtc(row.start);}catch{error.start='Укажите точное время UTC с миллисекундами и Z.';}
    try{end=parseStoCorrectionUtc(row.end);}catch{error.end='Укажите точное время UTC с миллисекундами и Z.';}
    if(start!==null&&(start<basis.allowedFromMs||start>basis.finishedAtMs))error.start='Начало вне допустимых границ.';
    if(end!==null&&(end<basis.allowedFromMs||end>basis.finishedAtMs))error.end='Конец вне допустимых границ.';
    if(start!==null&&end!==null&&start>=end)error.end='Конец должен быть позже начала.';
    if(start!==null&&start<previousEnd&&previousIndex>=0)error.start='Интервал '+(i+1)+' пересекается с интервалом '+(previousIndex+1)+' или нарушает порядок.';
    if(!error.start&&!error.end&&start!==null&&end!==null){intervals.push({startMs:start,endMs:end});previousEnd=end;previousIndex=i;}
    errors.push(error);
  }
  const totalMs=errors.some(e=>e.start||e.end)||draft.length>256?null:intervals.reduce((sum,i)=>sum+i.endMs-i.startMs,0);
  return {errors,totalMs,unchanged:totalMs!==null&&JSON.stringify(intervals)===JSON.stringify(basis.intervals)};
}
