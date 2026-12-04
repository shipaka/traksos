// Durable receipt lookup only. No task text, URL, actor id, bearer or replay
// payload stored. The opaque slot is derived from the exact current session
// and server-authorized vehicle scope. No automatic POST after restart.
const DB='traksos-fleet-task-receipts-v1',TABLE='receipts',LIMIT=512;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hex=/^[0-9a-f]{64}$/;
export type TaskReceiptHint={slot:string;requestId:string;createdAt:number};
const TTL=7*24*60*60*1000;
export async function fleetTaskReceiptSlot(token:string,scopeId:string,role:'owner'|'mechanic'){
  if(!token||!uuid.test(scopeId)||!['owner','mechanic'].includes(role))throw Error('Недоступен ключ подтверждения');
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['fleet-task-receipt-v1',token,scopeId,role])));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function checked(raw:unknown,slot:string):TaskReceiptHint{
  const x=raw as TaskReceiptHint;
  if(!x||Object.keys(x).sort().join(',')!=='createdAt,requestId,slot'||x.slot!==slot||
    !uuid.test(x.requestId)||!Number.isSafeInteger(x.createdAt)||x.createdAt<0)throw Error('Журнал подтверждений повреждён');
  return x;
}
type Op={kind:'read'}|{kind:'reserve';requestId:string}|{kind:'clear';requestId:string};
export function planFleetTaskReceipt(slot:string,raw:unknown,op:Op,now:number){
  if(!hex.test(slot)||!Number.isSafeInteger(now))throw Error('Неверный ключ подтверждения');
  const old=raw===undefined?null:checked(raw,slot);
  if(op.kind==='read')return {value:old,put:null,remove:false};
  if(!uuid.test(op.requestId))throw Error('Неверный номер запроса');
  if(op.kind==='clear')return {value:old?.requestId===op.requestId?null:old,put:null,remove:old?.requestId===op.requestId};
  if(old)return {value:old,put:null,remove:false};
  const put={slot,requestId:op.requestId,createdAt:now};
  return {value:put,put,remove:false};
}
async function open():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    let ended=false;
    const finish=(err?:unknown,db?:IDBDatabase)=>{if(ended){db?.close();return;}ended=true;clearTimeout(timer);if(err||!db){db?.close();reject(err??Error('Журнал недоступен'));}else resolve(db);};
    const timer=setTimeout(()=>finish(Error('Журнал недоступен: ожидание')),5000);
    try{
      const req=indexedDB.open(DB,1);
      req.onupgradeneeded=()=>{if(ended){req.transaction?.abort();return;}req.result.createObjectStore(TABLE,{keyPath:'slot'});};
      req.onblocked=()=>finish(Error('Журнал заблокирован'));
      req.onerror=()=>finish(req.error??Error('Журнал недоступен'));
      req.onsuccess=()=>{req.result.onversionchange=()=>req.result.close();finish(undefined,req.result);};
    }catch(e){finish(e);}
  });
}
export async function fleetTaskReceiptStore(slot:string,op:Op,isCurrent:()=>boolean){
  if(!isCurrent())throw Error('Рабочее назначение изменилось');
  const db=await open();
  try{
    if(!isCurrent())throw Error('Рабочее назначение изменилось');
    return await new Promise<TaskReceiptHint|null>((resolve,reject)=>{
      // One readwrite transaction serializes reservations across tabs. Commit
      // before sending. Expired other slots may be removed; the current slot
      // is never silently discarded, even when old.
      const tx=db.transaction(TABLE,'readwrite'),st=tx.objectStore(TABLE);
      let result:TaskReceiptHint|null=null,ended=false,ready=false;
      const finish=(e?:unknown)=>{if(ended)return;ended=true;clearTimeout(timer);if(e||!ready||!isCurrent())reject(e??Error('Назначение или журнал изменились'));else resolve(result);};
      const abort=(e:unknown)=>{try{tx.abort();}catch{}finish(e);};
      const timer=setTimeout(()=>abort(Error('Журнал: результат записи неизвестен')),5000);
      tx.oncomplete=()=>finish();tx.onabort=()=>finish(tx.error??Error('Журнал недоступен'));
      const read=st.get(slot);
      read.onsuccess=()=>{
        try{
          if(!isCurrent())throw Error('Рабочее назначение изменилось');
          const now=Date.now(),decision=planFleetTaskReceipt(slot,read.result,op,now);result=decision.value;
          if(decision.remove)st.delete(slot);
          if(!decision.put){ready=true;return;}
          const rows=st.getAll();
          rows.onsuccess=()=>{
            try{
              if(!isCurrent())throw Error('Рабочее назначение изменилось');
              let live=0;
              for(const raw of rows.result){
                const row=checked(raw,raw?.slot);
                if(!hex.test(row.slot))throw Error('Журнал повреждён');
                if(row.slot!==slot&&row.createdAt<now-TTL)st.delete(row.slot);else live++;
              }
              if(live>=LIMIT)throw Error('Достигнут предел журнала подтверждений');
              st.add(decision.put!);ready=true;
            }catch(e){abort(e);}
          };
        }catch(e){abort(e);}
      };
    });
  }finally{db.close();}
}
