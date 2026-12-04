import {createPrivateKey,createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[a-f0-9]{64}$/;
export type FounderGrant={licenseId:string;deviceFingerprint:string;plan:'PROFESSIONAL';term:'LIFETIME';signature:string};
export function founderGrantMessage(id:string,fingerprint:string):Buffer{
 if(!uuid.test(id)||!hex.test(fingerprint))throw Error('Invalid grant');
 return Buffer.from(['TRAKSOS-MINI-FOUNDER-GRANT-V1',id,fingerprint,'PROFESSIONAL','LIFETIME'].join('\n'),'ascii');
}
function validateKey(key:KeyObject){
 if(key.asymmetricKeyType!=='rsa'||(key.asymmetricKeyDetails?.modulusLength??0)<2048||
   (key.asymmetricKeyDetails?.modulusLength??0)>4096)throw Error('Invalid founder signing key');
 return key;
}
export function founderGrantSigner(env:NodeJS.ProcessEnv){
 const secret=env.MINI_FOUNDER_SIGNING_KEY_B64??'',expected=env.MINI_FOUNDER_PUBLIC_KEY??'';
 if(!secret||secret.length>8192||!expected||expected.length>2048)throw Error('Founder signer unavailable');
 const bytes=Buffer.from(secret,'base64');
 let key:KeyObject;
 try{key=validateKey(createPrivateKey({key:bytes,format:'der',type:'pkcs8'}));}finally{bytes.fill(0);}
 const publicKey=createPublicKey(key);
 if(publicKey.export({format:'der',type:'spki'}).toString('base64')!==expected)throw Error('Founder signer mismatch');
 return (licenseId:string,deviceFingerprint:string):FounderGrant=>{
  const msg=founderGrantMessage(licenseId,deviceFingerprint);
  const signature=sign('RSA-SHA256',msg,key);
  if(!verify('RSA-SHA256',msg,publicKey,signature))throw Error('Founder signing failed');
  return {licenseId,deviceFingerprint,plan:'PROFESSIONAL',term:'LIFETIME',signature:signature.toString('base64')};
 };
}
