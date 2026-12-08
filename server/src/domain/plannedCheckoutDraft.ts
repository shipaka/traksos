import {createHash} from 'node:crypto';

// This is a deterministic integrity identifier, not a signature, consent,
// bank transaction, authorization token, or secret.
function canonical(value:unknown):string{
  if(value===null||typeof value==='boolean'||typeof value==='string')return JSON.stringify(value);
  if(typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype){
    const object=value as Record<string,unknown>;
    return '{'+Object.keys(object).sort().map(k=>JSON.stringify(k)+':'+canonical(object[k])).join(',')+'}';
  }
  throw new TypeError('Non-JSON checkout snapshot');
}
export function checkoutDraftFingerprint(snapshot:unknown):string{
  return createHash('sha256').update('traksos:planned-checkout-draft:v1\n').update(canonical(snapshot)).digest('hex');
}
export function checkoutDraftExpiry(now:Date,activationAt:string):Date{
  const time=Date.parse(activationAt),at=now.getTime();
  if(!Number.isFinite(time)||!Number.isFinite(at)||time<=at)throw new RangeError('Planned preparation interval has elapsed');
  return new Date(Math.min(at+10*60_000,time));
}
