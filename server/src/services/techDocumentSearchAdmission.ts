import {createHmac} from 'node:crypto';
import type {Db,Queryable} from '../db/index.ts';
import type {TechDocumentSearchGate} from '../http/techDocumentSearchRoutes.ts';
import type {TechRevisionActor} from './techRevisionStore.ts';
import {liveTechDocumentRoles} from './techDocumentSearchAuthority.ts';
import type {TechCanonicalPolicy} from './techRevisionAuthority.ts';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function techDocumentAccountSlot(userId:string,key:Buffer){
  if(!uuid.test(userId)||!Buffer.isBuffer(key)||key.length!==32||key.every(b=>b===0))throw Error('invalid technical budget identity');
  return createHmac('sha256',key).update('tech-documents/v1:'+userId).digest().readUInt16BE(0)%1024;
}
async function charge(q:Queryable,slot:number,bucket:string,max:number){
  const row=await q.one<{used:number}>(`insert into tech_document_search_admission(slot,bucket,used) values($1,$2::bigint,1)
    on conflict(slot) do update set bucket=excluded.bucket,
      used=case when excluded.bucket>tech_document_search_admission.bucket then 1 else tech_document_search_admission.used+1 end
    where excluded.bucket>tech_document_search_admission.bucket
      or (excluded.bucket=tech_document_search_admission.bucket and tech_document_search_admission.used<$3)
    returning used`,[slot,bucket,max]);
  return !!row&&Number.isInteger(row.used)&&row.used>=1&&row.used<=max;
}
/** Search and source reads share one quota. Fixed minute, bounded account
 * slots intentionally share quota on collisions, never share authority.
 * Separate network/connection ingress budget still required before parser. */
export class PgTechDocumentSearchAdmission implements TechDocumentSearchGate{
  private key:Buffer;
  constructor(private db:Db,private ready:()=>boolean,key:Buffer,private policy:Pick<TechCanonicalPolicy,'accountAllowed'>){
    if(db.driver!=='pg'||typeof ready!=='function'||!Buffer.isBuffer(key)||key.length!==32||key.every(b=>b===0)||
      typeof policy?.accountAllowed!=='function')throw Error('technical search budget unavailable');
    this.key=Buffer.from(key);
  }
  enabled(){return this.ready()===true;}
  async admit(actor:TechRevisionActor){
    if(!this.enabled())return false;
    const rejected=new Error('quota unavailable');
    try{
      const slot=techDocumentAccountSlot(actor.userId,this.key);
      return await this.db.tx(async q=>{
        if(!await liveTechDocumentRoles(q,actor,(p,r)=>this.policy.accountAllowed(p,r))||!this.enabled())throw rejected;
        const clock=await q.one<{bucket:string}>(`select floor(extract(epoch from clock_timestamp())/60)::bigint::text as bucket`);
        if(!clock||!/^\d{1,15}$/.test(clock.bucket))throw rejected;
        if(!await charge(q,slot,clock.bucket,12)||!await charge(q,1024,clock.bucket,120)||!this.enabled())throw rejected;
        return true;
      });
    }catch{return false;}
  }
}
