// Explicit operator-configured HTTPS origin only; not a public HTTP endpoint.
// No HTTP request, client credential, raw certificate or error text leaves this probe.
import { connect, type TLSSocket } from 'node:tls';
import { isIP } from 'node:net';
import type { ExpiryReading } from '../domain/credentialExpiry.ts';

export function tlsExpiryTarget(origin: string): {host:string;port:number} {
  const url=new URL(origin);
  const host=url.hostname;
  if(url.protocol!=='https:' || url.username || url.password || url.pathname!=='/' ||
      url.search || url.hash || isIP(host) || host.includes(':') || !host.includes('.') ||
      !/^[a-z0-9.-]+$/.test(host)) throw new RangeError('expected configured HTTPS DNS origin');
  return {host,port:url.port?Number(url.port):443};
}
export function tlsExpiryFromPeer(validTo: unknown, atMs: number): ExpiryReading {
  const expiresAtMs=typeof validTo==='string'?Date.parse(validTo):NaN;
  if(!Number.isSafeInteger(expiresAtMs)||expiresAtMs<0)
    return {status:'unavailable',atMs};
  return {status:'observed',atMs,expiresAtMs};
}
export function tlsExpiryFromError(code: unknown, atMs: number): ExpiryReading {
  // A chain error can indicate an expired intermediate rather than the leaf.
  return {status:code==='CERT_HAS_EXPIRED'?'expired_certificate':'unavailable',atMs};
}
export async function probeTlsExpiry(origin: string, timeoutMs: number, now=Date.now): Promise<ExpiryReading> {
  const target=tlsExpiryTarget(origin);
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60_000)
    throw new RangeError('invalid TLS probe timeout');
  return new Promise(resolve=>{
    let socket:TLSSocket|undefined;
    let settled=false;
    const finish=(reading:ExpiryReading)=>{
      if(settled)return;
      settled=true;
      clearTimeout(timer);
      socket?.destroy();
      resolve(reading);
    };
    const timer=setTimeout(()=>finish({status:'unavailable',atMs:now()}),timeoutMs);
    try {
      socket=connect({host:target.host,port:target.port,servername:target.host,rejectUnauthorized:true});
      socket.on('error',(err:NodeJS.ErrnoException)=>finish(tlsExpiryFromError(err.code,now())));
      socket.once('close',()=>finish({status:'unavailable',atMs:now()}));
      socket.once('secureConnect',()=>{
        if(!socket?.authorized){finish({status:'unavailable',atMs:now()});return;}
        try {finish(tlsExpiryFromPeer(socket.getPeerCertificate().valid_to,now()));}
        catch {finish({status:'unavailable',atMs:now()});}
      });
    } catch {finish({status:'unavailable',atMs:now()});}
  });
}
