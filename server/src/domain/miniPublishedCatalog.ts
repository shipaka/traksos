import { createPrivateKey, sign } from 'node:crypto';
import { dtcIdentity,dtcRevision,isDeferredScopedDtc,type PublishedDtc } from './sharedDtcCatalog.ts';

const MAGIC=Buffer.from('TRAKDTC1','ascii');
export const MAX_MINI_CATALOG_BYTES=16*1024*1024;
const MAX_ROWS=50000;
const MAX_VALIDITY_SECONDS=7*86400;
const u32=(n:number)=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
const u64=(n:number)=>{const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(n));return b;};
const text=(s:string,max=2048)=>{
  if(typeof s!=='string'||/[\u0000-\u001f\u007f]/.test(s))throw Error('Invalid catalogue text');
  const b=Buffer.from(s,'utf8');
  if(b.toString('utf8')!==s||b.length>max)throw Error('Catalogue text exceeds bound');
  return Buffer.concat([u32(b.length),b]);
};
function https(s:string){
  const u=new URL(s);
  if(u.protocol!=='https:'||!u.hostname||u.username||u.password)throw Error('Invalid catalogue source');
  return s;
}
function canonicalCode(s:string){
  const m=/^(\d{1,6}):(\d{1,2})$/.exec(s);
  return !!m&&Number(m[1])<=524287&&Number(m[2])<=31&&s===Number(m[1])+':'+Number(m[2]);
}
const concrete=(v:string)=>!!v.trim()&&v===v.trim()&&!/[\u0000-\u001f\u007f*]/.test(v)&&!/^(unknown|any|all|неизвестно|любой|-)$/i.test(v)&&!v.toUpperCase().includes('SCOPE-SHA256:');

// Separate from research_only exports. Only driver-published J1939 records with
// explicit applicability are projected; scoped/quarantined records remain withheld.
export function encodeMiniPublishedCatalog(records:PublishedDtc[],sequence:number,issuedAt:number,expiresAt:number,privateKeyPem:string){
  if(!Number.isSafeInteger(sequence)||sequence<1||sequence>0x7fffffff||
    !Number.isSafeInteger(issuedAt)||issuedAt<1||!Number.isSafeInteger(expiresAt)||
    expiresAt<=issuedAt||expiresAt-issuedAt>MAX_VALIDITY_SECONDS)throw Error('Invalid catalogue release metadata');
  const key=createPrivateKey(privateKeyPem);
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1')throw Error('P-256 signing key required');
  const rows:{id:string;bytes:Buffer}[]=[];
  const ids=new Set<string>();
  let total=0;
  for(const d of records){
    if(d.audience!=='driver'||d.protocol!=='J1939'||d.review_state!=='approved'||isDeferredScopedDtc(d)||
      d.id!==dtcIdentity(d)||d.revision!==dtcRevision(d)||!canonicalCode(d.code))continue;
    if(!d.source_license.trim())continue;
    for(const a of d.applicability){
      if(a.vehicle_kind!=='truck'&&a.vehicle_kind!=='trailer')continue;
      if(![a.vehicle_make,a.vehicle_model,a.component_variant,a.system_name].every(concrete)||
        (a.generation!==''&&!concrete(a.generation))||
        a.year_from===null||a.year_to===null||!Number.isInteger(a.year_from)||!Number.isInteger(a.year_to)||
        a.year_from<1980||a.year_to>2100||a.year_from>a.year_to)continue;
      const title=d.title_ru||d.title_en;
      if(!title.trim())continue;
      const id=JSON.stringify([d.id,a.id]);
      if(ids.has(id))throw Error('Duplicate catalogue association');
      ids.add(id);
      const bytes=Buffer.concat([text(d.id),text(a.id),text(d.revision,64),text(d.code,16),
        text(title,2048),text(https(d.source_url)),text(d.source_license,1024),text(https(a.evidence_url)),
        text(a.vehicle_kind,16),text(a.vehicle_make,512),text(a.vehicle_model,512),text(a.generation,512),
        text(a.component_variant,1024),text(a.system_name,512),u32(a.year_from),u32(a.year_to)]);
      total+=bytes.length;
      if(rows.length>=MAX_ROWS||total>MAX_MINI_CATALOG_BYTES-256)throw Error('Catalogue release exceeds bound');
      rows.push({id,bytes});
    }
  }
  rows.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const payload=Buffer.concat([u32(rows.length),...rows.map(r=>r.bytes)]);
  const body=Buffer.concat([MAGIC,u32(sequence),u64(issuedAt),u64(expiresAt),u32(payload.length),payload]);
  const signature=sign('sha256',body,{key,dsaEncoding:'der'});
  const envelope=Buffer.concat([body,u32(signature.length),signature]);
  if(envelope.length>MAX_MINI_CATALOG_BYTES)throw Error('Catalogue release exceeds bound');
  return {envelope,sequence,rows:rows.length};
}
