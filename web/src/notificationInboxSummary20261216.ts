/** Inbox metadata only: no name, content, identifiers passed to chat or storage. */
export type InboxSnapshot={count:number;latest:number|null;initialized:boolean;delivered:boolean};
export const initialInbox:InboxSnapshot={count:0,latest:null,initialized:false,delivered:false};
export function applyInboxSnapshot(previous:InboxSnapshot,result:{unread:unknown;items?:unknown},inInbox:boolean):InboxSnapshot {
  if(typeof result.unread!=='number'||!Number.isSafeInteger(result.unread)||result.unread<0)return previous;
  const count=result.unread;
  const first:unknown=Array.isArray(result.items)?result.items[0]:undefined;
  const item=first&&typeof first==='object'&&'id' in first&&'read_at' in first&&
    typeof first.id==='number'&&Number.isSafeInteger(first.id)&&first.id>0&&
    (first.read_at===null||typeof first.read_at==='string')?{id:first.id,unread:first.read_at===null}:null;
  // A count-only response can't establish that a specific notice arrived.
  const usable=item?(!item.unread||count>0):Array.isArray(result.items)&&result.items.length===0&&count===0;
  const isNew=!!item&&item.unread&&usable&&previous.initialized&&(previous.latest===null||item.id>previous.latest);
  return {count,latest:item&&usable?Math.max(previous.latest??0,item.id):previous.latest,
    initialized:previous.initialized||usable,delivered:!inInbox&&count>0&&(previous.delivered||isNew)};
}
