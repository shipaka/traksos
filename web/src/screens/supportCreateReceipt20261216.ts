export type PendingSupportCreate=Readonly<{topic:string;text:string;createKey:string}>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const v4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function beginSupportCreate(topic:string,text:string,makeKey:()=>string):PendingSupportCreate{
 if(topic.length<2||topic.length>80||text.trim().length<3||text.length>2000)throw Error('Некорректное обращение');
 const createKey=makeKey().toLowerCase();
 if(!v4.test(createKey))throw Error('Некорректный ключ обращения');
 return {topic,text:text.trim(),createKey};
}
export function confirmedSupportCreate(raw:unknown,pending:PendingSupportCreate):string|null{
 if(!raw||typeof raw!=='object')return null;
 const x=raw as Record<string,unknown>,r=x.createReceipt;
 if(typeof x.id!=='string'||!uuid.test(x.id)||!['open','closed'].includes(String(x.status))||typeof x.replayed!=='boolean'||!r||typeof r!=='object')return null;
 const receipt=r as Record<string,unknown>;
 return receipt.ticketId===x.id&&receipt.createKey===pending.createKey?x.id:null;
}
