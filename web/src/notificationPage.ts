export type Notice={id:number;title?:string|null;body:string;kind:string;created_at:string;read_at:string|null;data?:{orderId?:string;ticketId?:string}};
export type NoticePage={unread:number;items:Notice[];nextBefore:number|null};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validId=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>0&&v<=2147483647;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
export function decodeNotificationPage(value:unknown,before:number|null):NoticePage{
  const fail=()=>{throw new Error('Некорректный ответ истории уведомлений');};
  if(!record(value)||typeof value.unread!=='number'||!Number.isSafeInteger(value.unread)||value.unread<0
    ||!Array.isArray(value.items)||value.items.length>100)return fail();
  let prev=before??2147483648,unreadOnPage=0;
  const items:Notice[]=[];
  for(const n of value.items){
    if(!record(n)||!validId(n.id)||n.id>=prev||typeof n.kind!=='string'||typeof n.body!=='string'
      ||(n.title!==undefined&&n.title!==null&&typeof n.title!=='string')||!date(n.created_at)
      ||(n.read_at!==null&&!date(n.read_at)))return fail();
    prev=n.id;if(n.read_at===null)unreadOnPage++;
    const data=record(n.data)?n.data:{};
    items.push({id:n.id,kind:n.kind,body:n.body,title:n.title,created_at:n.created_at,read_at:n.read_at,
      data:{...(uuid(data.orderId)?{orderId:data.orderId}:{}),...(uuid(data.ticketId)?{ticketId:data.ticketId}:{})}});
  }
  const cursor=value.nextBefore;
  if(unreadOnPage>value.unread||!(cursor===null||validId(cursor)&&items.length>0&&cursor===prev))return fail();
  return {unread:value.unread,items,nextBefore:cursor};
}
