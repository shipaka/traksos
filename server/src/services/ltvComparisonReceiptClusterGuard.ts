import type {Db} from "../db/index.ts";

export interface LtvReceiptClusterGuard {
  run<T>(actorDigest:string,live:()=>boolean,work:(held:()=>Promise<boolean>)=>Promise<T>):Promise<T|null>;
}
const digest=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const int=(x:unknown,min:number,max:number):x is number=>
  typeof x==="number"&&Number.isSafeInteger(x)&&x>=min&&x<=max;

/** One dedicated guard connection remains pinned to the transaction while
 * the actual operation settles. No lease, retry of work or lock reacquisition.
 * The existing Db.tx can retry serialization/deadlock errors: refuse callback
 * reentry even if the previous commit outcome was uncertain. */
export function createLtvReceiptClusterGuard(db:Db):LtvReceiptClusterGuard{
  return {async run<T>(actorDigest:string,live:()=>boolean,work:(held:()=>Promise<boolean>)=>Promise<T>):Promise<T|null>{
    let entered=false;
    try{
      if(db.driver!=="pg"||!digest(actorDigest)||!live())return null;
      const result=await db.tx(async q=>{
        if(entered||!live())return null;
        entered=true;
        await q.query("set transaction isolation level read committed");
        await q.query("set local statement_timeout = '5s'");
        await q.query("set local lock_timeout = '2s'");
        await q.query("set local idle_in_transaction_session_timeout = '180s'");
        if(!live())return null;
        const row=await q.one<{slot:unknown;backend:unknown}>(
          "select ltv_security.acquire_ltv_receipt_slot($1) as slot, pg_backend_pid() as backend",[actorDigest]);
        const slot=row?.slot,backend=row?.backend;
        if(!int(slot,1,16)||!int(backend,1,2147483647)||!live())return null;
        let lost=false;
        const held=async()=>{
          if(lost||!live()){lost=true;return false;}
          try{
            const r=await q.one<{ok:unknown}>(
              "select pg_backend_pid()=$3::integer and ltv_security.holds_ltv_receipt_slot($1,$2::integer) as ok",
              [actorDigest,slot,backend]);
            if(r?.ok!==true||!live())lost=true;
          }catch{lost=true;}
          return !lost;
        };
        if(!await held())return null;
        const value=await work(held);
        return await held()?value:null;
      });
      // Only a successfully acknowledged transaction and still-live request
      // may disclose the result. Locks have been released by transaction end.
      return live()?result:null;
    }catch{return null;}
  }};
}
