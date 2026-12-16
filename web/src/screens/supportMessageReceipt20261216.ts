export type PendingSupportMessage=Readonly<{body:string;requestKey:string}>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function beginSupportMessage(body:string,makeKey:()=>string):PendingSupportMessage{
 if(!body.trim()||body.length>2000)throw Error('Некорректное сообщение');
 const requestKey=makeKey().toLowerCase();
 if(!uuid.test(requestKey))throw Error('Некорректный ключ сообщения');
 return {body,requestKey};
}
export function confirmsSupportMessage(raw:unknown,ticketId:string,pending:PendingSupportMessage):boolean{
 if(!raw||typeof raw!=='object')return false;
 const x=raw as Record<string,unknown>,r=x.messageReceipt;
 if(x.id!==ticketId||x.messageRequestKeys!==true||!['open','closed'].includes(String(x.status))||!r||typeof r!=='object')return false;
 const receipt=r as Record<string,unknown>;
 return receipt.ticketId===ticketId&&receipt.requestKey===pending.requestKey;
}
