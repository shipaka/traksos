import {createHash,createPublicKey,type KeyObject} from 'node:crypto';
import type {Queryable} from '../db/index.ts';
import {summarizeAdminAuditSignals} from '../domain/adminAuditSignals.ts';
import type {AuditWindow} from './adminAuditSnapshot.ts';
import type {AuditOwnerAuthorityPorts,ProtectedAuditOwnerPolicy} from './adminAuditOwnerAuthority.ts';
import {adminAuditEvidenceCommitment,type AuditEvidencePorts} from './adminAuditEvidence.ts';

export interface AdminAuditProtectedStoreOptions{
  deployment:string;ownerId:string;sandbox:boolean;
  adminPhones:readonly string[];moderatorPhones:readonly string[];
  // Explicit independently provisioned public keys, never read from audit_log.
  pinnedKeys:Readonly<Record<string,KeyObject>>;
  maxAttestationAgeMs:number;
}
type ControlRow={enabled:boolean;owner_id:string;generation:string;window:unknown;key_id:string;fingerprint:string;attestation:unknown};
const name=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9._:-]{1,120}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const phone=(v:unknown):v is string=>typeof v==='string'&&/^\+[1-9][0-9]{7,14}$/.test(v);
const hex=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length===n&&/^[0-9a-f]+$/.test(v);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
export function createAdminAuditProtectedStore(o:AdminAuditProtectedStoreOptions):{
  readPolicy:AuditOwnerAuthorityPorts['readPolicy'];evidence:AuditEvidencePorts
}|null{
  try{
    if(!o||o.sandbox!==false||!name(o.deployment)||!uuid(o.ownerId)||
      !Array.isArray(o.adminPhones)||o.adminPhones.length!==1||!phone(o.adminPhones[0])||
      !Array.isArray(o.moderatorPhones)||!o.moderatorPhones.every(phone)||o.moderatorPhones.includes(o.adminPhones[0])||
      !Number.isSafeInteger(o.maxAttestationAgeMs)||o.maxAttestationAgeMs<1||o.maxAttestationAgeMs>86400000||
      !o.pinnedKeys)return null;
    const {deployment,ownerId,maxAttestationAgeMs}=o;
    const adminPhones=[...o.adminPhones],moderatorPhones=[...o.moderatorPhones];
    const pins=new Map<string,{key:KeyObject;fingerprint:string}>();
    const entries=Object.entries(o.pinnedKeys);
    if(entries.length<1||entries.length>16)return null;
    for(const [id,key] of entries){
      if(!name(id)||key.type!=='public'||key.asymmetricKeyType!=='ed25519')return null;
      const der=key.export({type:'spki',format:'der'});
      pins.set(id,{key:createPublicKey({key:der,type:'spki',format:'der'}),fingerprint:sha(der)});
    }
    async function current(q:Queryable){
      try{
        const row=await q.one<ControlRow>(`
          select c.enabled,c.owner_id::text,c.generation::text,c.window,
            c.key_id,k.fingerprint,c.attestation
          from admin_audit_control c join admin_audit_trusted_key k
            on k.deployment=c.deployment and k.key_id=c.key_id
          where c.deployment=$1 and c.enabled=true and k.enabled=true`,[deployment]);
        if(!row||row.enabled!==true||row.owner_id!==ownerId||
          typeof row.generation!=='string'||!/^[1-9][0-9]{0,18}$/.test(row.generation)||
          BigInt(row.generation)>9223372036854775807n||!name(row.key_id)||
          !hex(row.fingerprint,64)||pins.get(row.key_id)?.fingerprint!==row.fingerprint||
          !record(row.window)||!record(row.attestation))return null;
        const w=structuredClone(row.window) as unknown as AuditWindow;
        if(summarizeAdminAuditSignals({...w,coverage:'complete',observations:[]}).status!=='complete')return null;
        const commitment=adminAuditEvidenceCommitment(w,[]);
        const a=row.attestation;
        if(!commitment||a.schema!=='admin-audit-evidence-v1'||a.deployment!==deployment||
          a.keyId!==row.key_id||a.fromMs!==w.fromMs||a.toMs!==w.toMs||a.policyDigest!==commitment.policyDigest||
          !hex(a.signature,128))return null;
        // Current selection and signature are bound into the epoch; external
        // control must still rotate generation on every revoke/restore.
        const epoch=sha(JSON.stringify(['audit-control-v1',deployment,row.generation,row.key_id,row.fingerprint,a.signature]));
        return {window:w,epoch,keyId:row.key_id,attestation:structuredClone(a)};
      }catch{return null;}
    }
    async function readPolicy(q:Queryable):Promise<ProtectedAuditOwnerPolicy|null>{
      const c=await current(q);
      return c?{enabled:true,sandbox:false,ownerId,adminPhones:[...adminPhones],moderatorPhones:[...moderatorPhones],epoch:c.epoch,window:c.window}:null;
    }
    const evidence:AuditEvidencePorts={deployment,maxAttestationAgeMs,
      async load(q,w){
        const c=await current(q),p=adminAuditEvidenceCommitment(w,[]);
        if(!c||!p||c.attestation.policyDigest!==p.policyDigest)return null;
        return c.attestation;
      },
      async resolveKey(q,id){
        const c=await current(q);
        return c&&c.keyId===id?pins.get(id)?.key??null:null;
      }
    };
    return {readPolicy,evidence};
  }catch{return null;}
}
