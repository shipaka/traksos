import {checkedSealed,type StoRecoverySealed,type StoRecoveryStorage} from './stoEmployeeTimeRecovery.ts';

const DB='traksos-sto-receipt-candidate',STORE='sessions',VERSION=1;
const DEADLINE=5000,MAX_SLOTS=128;
type Row={version:1;slot:string;state:'active'|'revoked';pending:StoRecoverySealed|null};
type Operation={kind:'initialize'}|{kind:'revoke'}|{kind:'read'}|
  {kind:'reserve';sealed:StoRecoverySealed}|{kind:'remove';sealed:StoRecoverySealed};
type Decision={row?:Row;value:StoRecoverySealed|null|boolean};
const validSlot=(s:string)=>typeof s==='string'&&/^[a-zA-Z0-9_-]{16,128}$/.test(s);
function checkedRow(raw:unknown,slot:string):Row{
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).sort().join(',')!=='pending,slot,state,version')
    throw Error('recovery row invalid');
  const r=raw as Row;
  if(r.version!==1||r.slot!==slot||!['active','revoked'].includes(r.state)||
    (r.state==='revoked'&&r.pending!==null))throw Error('recovery row invalid');
  return {...r,pending:r.pending===null?null:checkedSealed(r.pending)};
}
const same=(a:StoRecoverySealed,b:StoRecoverySealed)=>a.version===b.version&&a.iv===b.iv&&a.ciphertext===b.ciphertext;
/** Pure transition executed inside one IDB transaction; missing is not an
 * empty active session. Revoked slots cannot be initialized again. */
export function planStoRecoveryStorage(slot:string,raw:unknown,op:Operation):Decision{
  if(!validSlot(slot))throw Error('invalid recovery slot');
  const existing=raw===undefined?null:checkedRow(raw,slot);
  if(op.kind==='initialize'){
    if(existing)throw Error('recovery slot already exists');
    return {row:{version:1,slot,state:'active',pending:null},value:true};
  }
  if(op.kind==='revoke'){
    if(!existing)throw Error('recovery session missing');
    if(existing.state==='revoked')return {value:true};
    return {row:{version:1,slot,state:'revoked',pending:null},value:true};
  }
  if(!existing||existing.state!=='active')throw Error('recovery session unavailable');
  if(op.kind==='read')return {value:existing.pending};
  const sealed=checkedSealed(op.sealed);
  if(op.kind==='reserve'){
    if(existing.pending)return {value:existing.pending};
    return {row:{...existing,pending:sealed},value:sealed};
  }
  if(!existing.pending||!same(existing.pending,sealed))return {value:false};
  return {row:{...existing,pending:null},value:true};
}
type Fence={slot:string;isCurrent:()=>boolean};
function current(f:Fence){
  try{return validSlot(f.slot)&&f.isCurrent()===true;}catch{return false;}
}
function open(factory:IDBFactory,f:Fence,create:boolean):Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    let ended=false;
    const finish=(error?:unknown,db?:IDBDatabase)=>{
      if(ended){db?.close();return;}
      ended=true;clearTimeout(timer);
      if(error||!db){db?.close();reject(error??Error('recovery storage unavailable'));}else resolve(db);
    };
    const timer=setTimeout(()=>finish(Error('recovery storage open timeout')),DEADLINE);
    try{
      const req=factory.open(DB,VERSION);
      req.onupgradeneeded=e=>{
        if(ended||!create||!current(f)||e.oldVersion!==0){
          try{req.transaction?.abort();}catch{}return;
        }
        try{req.result.createObjectStore(STORE,{keyPath:'slot'});}catch{
          try{req.transaction?.abort();}catch{}
        }
      };
      req.onblocked=()=>finish(Error('recovery database blocked'));
      req.onerror=()=>finish(req.error??Error('recovery database unavailable'));
      req.onsuccess=()=>{
        const db=req.result;
        if(ended||!current(f)||!db.objectStoreNames.contains(STORE)){
          db.close();finish(Error('recovery database unavailable'));return;
        }
        db.onversionchange=()=>db.close();finish(undefined,db);
      };
    }catch(error){finish(error);}
  });
}
async function run(factory:IDBFactory,f:Fence,op:Operation):Promise<Decision['value']>{
  if(!current(f))throw Error('recovery session changed');
  const db=await open(factory,f,op.kind==='initialize');
  try{
    if(!current(f))throw Error('recovery session changed');
    const result=await new Promise<Decision['value']>((resolve,reject)=>{
      const tx=db.transaction(STORE,op.kind==='read'?'readonly':'readwrite');
      const store=tx.objectStore(STORE);
      let ended=false,selected:Decision|undefined;
      const finish=(error?:unknown)=>{
        if(ended)return;ended=true;clearTimeout(timer);
        if(error||!selected||!current(f))reject(error??Error('recovery transaction unavailable'));
        else resolve(selected.value);
      };
      const abort=(error:unknown)=>{
        try{tx.abort();}catch{/* commit may already have occurred */}
        finish(error);
      };
      const timer=setTimeout(()=>abort(Error('recovery transaction timeout; outcome unknown')),DEADLINE);
      tx.oncomplete=()=>finish();
      tx.onabort=()=>finish(tx.error??Error('recovery transaction aborted'));
      tx.onerror=()=>{/* abort handles request errors */};
      const read=store.get(f.slot);
      read.onsuccess=()=>{
        try{
          if(ended||!current(f))throw Error('recovery session changed');
          selected=planStoRecoveryStorage(f.slot,read.result,op);
          if(!selected.row)return;
          if(op.kind==='initialize'){
            const count=store.count();
            count.onsuccess=()=>{
              try{
                if(ended||!current(f)||count.result>=MAX_SLOTS||!selected?.row)
                  throw Error('recovery slot limit');
                store.add(selected.row);
              }catch(error){abort(error);}
            };
          }else store.put(selected.row);
        }catch(error){abort(error);}
      };
    });
    if(!current(f))throw Error('recovery session changed');
    return result;
  }finally{db.close();}
}
/** Explicit trusted lifecycle call ONLY for a newly issued, never-used slot.
 * Existing/missing recovery records must never be repaired by auto-init.
 * The caller owns stable opaque slot issuance and key lifecycle. */
export async function initializeStoRecoverySession(factory:IDBFactory,f:Fence){
  return await run(factory,f,{kind:'initialize'})===true;
}
/** Trusted exact-session logout fence; erases ciphertext and leaves tombstone.
 * A local revoke does not cancel any server command. Requires user-facing
 * disclosure and confirmed logout; fence must remain valid during this call. */
export async function revokeStoRecoverySession(factory:IDBFactory,f:Fence){
  return await run(factory,f,{kind:'revoke'})===true;
}
export class StoIndexedRecoveryStore implements StoRecoveryStorage{
  constructor(private factory:IDBFactory,private fence:Fence){}
  private check(slot:string){
    if(slot!==this.fence.slot||!current(this.fence))throw Error('recovery session mismatch');
  }
  async reserve(slot:string,sealed:StoRecoverySealed){
    this.check(slot);
    return checkedSealed(await run(this.factory,this.fence,{kind:'reserve',sealed:checkedSealed(sealed)}));
  }
  async read(slot:string){
    this.check(slot);
    const value=await run(this.factory,this.fence,{kind:'read'});
    return value===null?null:checkedSealed(value);
  }
  async removeExact(slot:string,sealed:StoRecoverySealed){
    this.check(slot);
    return await run(this.factory,this.fence,{kind:'remove',sealed:checkedSealed(sealed)})===true;
  }
}
