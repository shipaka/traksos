import { createPrivateKey,createPublicKey,sign,verify,type KeyObject } from 'node:crypto';
import { parseMiniReferenceSnapshot,MINI_REFERENCE_MAX_BYTES } from './miniReferenceSnapshot.ts';

export type RepairManifest=Readonly<{version:number;size:number;sha256:string;signature:string}>;
export function repairSignatureMessage(m:Pick<RepairManifest,'version'|'size'|'sha256'>):Buffer{
  if(!Number.isSafeInteger(m.version)||m.version<1||m.version>2147483647||
    !Number.isSafeInteger(m.size)||m.size<1||m.size>MINI_REFERENCE_MAX_BYTES||!/^[a-f0-9]{64}$/.test(m.sha256))
    throw Error('Invalid repair manifest');
  return Buffer.from('traksos-mini-repair-v2\n'+m.version+'\n'+m.size+'\n'+m.sha256+'\n','utf8');
}
function rsa(key:KeyObject):KeyObject{
  if(key.asymmetricKeyType!=='rsa'||(key.asymmetricKeyDetails?.modulusLength??0)<2048||
    (key.asymmetricKeyDetails?.modulusLength??0)>8192)throw Error('RSA key must be 2048–8192 bits');
  return key;
}
function decode(s:string,max:number):Buffer{
  if(!s||s.length>max||!/^[A-Za-z0-9+/]+={0,2}$/.test(s))throw Error('Invalid base64');
  const bytes=Buffer.from(s,'base64');
  if(bytes.toString('base64')!==s)throw Error('Noncanonical base64');
  return bytes;
}
export function verifyRepairManifest(m:RepairManifest,publicSpki:string):boolean{
  try{
    const key=rsa(createPublicKey({key:decode(publicSpki,2048),format:'der',type:'spki'}));
    return verify('RSA-SHA256',repairSignatureMessage(m),key,decode(m.signature,2048));
  }catch{return false;}
}
export function signRepairSnapshot(raw:Uint8Array,version:number,privatePem:Buffer,passphrase?:string){
  const snapshot=parseMiniReferenceSnapshot(raw);
  if(snapshot.schema!==2)throw Error('Only research snapshot schema 2 may be signed');
  const key=rsa(createPrivateKey({key:privatePem,format:'pem',...(passphrase?{passphrase}:{})}));
  const publicSpki=createPublicKey(key).export({format:'der',type:'spki'}).toString('base64');
  if(publicSpki.length>2048)throw Error('Public key exceeds client bound');
  const core={version,size:raw.byteLength,sha256:snapshot.sha256};
  const signature=sign('RSA-SHA256',repairSignatureMessage(core),key).toString('base64');
  const manifest={...core,signature};
  if(!verifyRepairManifest(manifest,publicSpki))throw Error('Signature self-check failed');
  return {manifest,publicSpki,rowCount:snapshot.rowCount,repairRows:snapshot.rows.filter(r=>r.repair).length};
}
