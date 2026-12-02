import {consultTariffOriginAllowed} from './consultTariffSecurePost.ts';
const paths=new Set(['/api/consult/specialty/quote','/api/consult/specialty/terms','/api/consult/specialty/capability']);
type Env=Readonly<{origin:()=>string;apiBase:()=>string;sandbox:()=>boolean;token:()=>string|null;active:()=>boolean;
  fetch:(url:string,init:RequestInit)=>Promise<Response>}>;
/** Only review endpoints. No generic POST, checkout, retries or redirects. */
export function createConsultSpecialtyReviewPost(e:Env){
  return async(path:string,body:unknown,external?:AbortSignal):Promise<unknown>=>{
    let timer:ReturnType<typeof setTimeout>|undefined,controller:AbortController|undefined;
    const abort=()=>controller?.abort();
    try{
      const token=e.token(),origin=e.origin();
      const live=()=>e.active()&&e.token()===token&&e.origin()===origin&&consultTariffOriginAllowed(origin,e.apiBase(),e.sandbox());
      if(!paths.has(path)||!token||!/^[A-Za-z0-9_-]{43}$/.test(token)||!live()||external?.aborted)return null;
      const encoded=JSON.stringify(body);
      if(typeof encoded!=='string'||new TextEncoder().encode(encoded).byteLength>2048)return null;
      controller=new AbortController();external?.addEventListener('abort',abort,{once:true});
      if(external?.aborted)abort();
      timer=setTimeout(abort,30000);
      const res=await e.fetch(origin+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},
        body:encoded,cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal});
      if(!res.ok||res.redirected||!live()||controller.signal.aborted||
         !/^application\/json(?:;|$)/i.test(res.headers.get('content-type')??'')||!res.body)return null;
      const reader=res.body.getReader(),bytes=new Uint8Array(16384);let used=0;
      try{
        while(true){
          const item=await reader.read();if(item.done)break;
          if(!live()||controller.signal.aborted||item.value.byteLength>bytes.length-used){abort();return null;}
          bytes.set(item.value,used);used+=item.value.byteLength;
        }
        const parsed:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,used)));
        return live()&&!controller.signal.aborted?parsed:null;
      }finally{bytes.fill(0);void reader.cancel().catch(()=>{});reader.releaseLock();}
    }catch{return null;}finally{abort();if(timer!==undefined)clearTimeout(timer);external?.removeEventListener('abort',abort);}
  };
}
