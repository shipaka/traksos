import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,verify} from 'node:crypto';
import {founderGrantSigner,founderGrantMessage} from '../src/domain/miniFounderGrant.ts';
test('founder grant verifies only for signed license and device',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const env={MINI_FOUNDER_SIGNING_KEY_B64:privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),MINI_FOUNDER_PUBLIC_KEY:publicKey.export({type:'spki',format:'der'}).toString('base64')};
 const id='12345678-1234-4234-8234-123456789abc',fp='a'.repeat(64);
 const g=founderGrantSigner(env)(id,fp),sig=Buffer.from(g.signature,'base64');
 assert.equal(verify('RSA-SHA256',founderGrantMessage(id,fp),publicKey,sig),true);
 assert.equal(verify('RSA-SHA256',founderGrantMessage(id,'b'.repeat(64)),publicKey,sig),false);
 assert.throws(()=>founderGrantSigner({...env,MINI_FOUNDER_PUBLIC_KEY:'wrong'}));
});
