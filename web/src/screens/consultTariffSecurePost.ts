/** Shared protected transport for the isolated consultation admin workspace.
 * Exact fixed paths, same-origin HTTPS, no redirect, cookies, retry or error
 * payload propagation. Dependency injection keeps network tests synthetic. */
const allowed=new Set(['/api/admin/consult/tariff/review','/api/admin/consult/tariff/confirm','/api/admin/consult/tariff/decision']);
type Env=Readonly<{origin:()=>string;apiBase:()=>string;sandbox:()=>boolean;token:()=>string|null;
  fetch:(url:string,init:RequestInit)=>Promise<Response>}>;
export function consultTariffOriginAllowed(origin:string,apiBase:string,sandbox:boolean):boolean{
  try{
    const page=new URL(origin),api=new URL(apiBase||origin,origin);
    return sandbox===false&&page.protocol==='https:'&&page.origin===origin&&api.origin===origin&&
      !api.username&&!api.password&&api.pathname==='/'&&!api.search&&!api.hash;
  }catch{return false;}
}
export function createConsultTariffSecurePost(e:Env){
  const secure=()=>{try{return consultTariffOriginAllowed(e.origin(),e.apiBase(),e.sandbox());}catch{return false;}};
  return async(path:string,body:unknown):Promise<unknown>=>{
    if(!allowed.has(path)||!secure())return null;
    const token=e.token(),origin=e.origin();
    if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))return null;
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),30000);
    try{
      const r=await e.fetch(origin+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},
        body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',signal:abort.signal});
      if(!r.ok||r.redirected||e.token()!==token||e.origin()!==origin||!secure())return null;
      const v:unknown=await r.json();
      return !abort.signal.aborted&&e.token()===token&&e.origin()===origin&&secure()?v:null;
    }catch{return null;}finally{clearTimeout(timer);}
  };
}
