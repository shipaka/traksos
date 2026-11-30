// #336: standalone public availability probe; does not import app, DB or secrets.
// The origin is operator-configured, never taken from user input.
export type ProbeStatus = 'available' | 'timeout' | 'network_error' | 'http_error' | 'invalid_response';
export interface ExternalObservation {
  atMs: number;
  web: ProbeStatus;
  api: ProbeStatus;
  database: 'available' | 'unavailable' | 'unknown';
}
type Fetcher = typeof fetch;
function originOf(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' ||
      url.search || url.hash) throw new RangeError('expected configured HTTPS origin');
  return url.origin;
}
async function request(url: string, kind: 'web' | 'api', timeoutMs: number, fetcher: Fetcher):
  Promise<{status: ProbeStatus; database: ExternalObservation['database']}> {
  const result = (status: ProbeStatus, database: ExternalObservation['database'] = 'unknown') => ({status,database});
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(url, {method:'GET',redirect:'manual',cache:'no-store',
      signal:controller.signal,headers:{accept:kind==='api'?'application/json':'text/html'}});
    const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (response.status !== 200 || type !== (kind==='api'?'application/json':'text/html')) {
      void response.body?.cancel().catch(()=>{});
      return result(response.status!==200?'http_error':'invalid_response');
    }
    if (kind==='web') {
      // Reachable HTML only; does not claim JS execution or functional UX.
      void response.body?.cancel().catch(()=>{});
      return result('available');
    }
    if (!response.body) return result('invalid_response');
    const reader = response.body.getReader();
    let size=0;
    const chunks: Uint8Array[]=[];
    try {
      for (;;) {
        const {done,value}=await reader.read();
        if(done) break;
        size+=value.byteLength;
        if(size>4096) { void reader.cancel().catch(()=>{}); return result('invalid_response'); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    let parsed: unknown;
    try { parsed=JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return result('invalid_response'); }
    if (!parsed || typeof parsed!=='object' || !('ok' in parsed) || parsed.ok!==true ||
        !('db' in parsed) || typeof parsed.db!=='boolean' ||
        !('sandbox' in parsed) || parsed.sandbox!==false)
      return result('invalid_response');
    return result('available',parsed.db?'available':'unavailable');
  } catch {
    return result(controller.signal.aborted?'timeout':'network_error');
  } finally { clearTimeout(timer); }
}
export async function probeExternalTechnical(origin: string, timeoutMs: number,
  fetcher: Fetcher=fetch, now:()=>number=Date.now): Promise<ExternalObservation> {
  const base=originOf(origin);
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)
    throw new RangeError('invalid probe timeout');
  const [web,api]=await Promise.all([request(base+'/', 'web',timeoutMs,fetcher),
    request(base+'/api/health','api',timeoutMs,fetcher)]);
  return {atMs:now(),web:web.status,api:api.status,database:api.database};
}

export type ExternalState = {active:boolean; lastAtMs:number|null; failures:number; successes:number};
export const initialExternalState = ():ExternalState => ({active:false,lastAtMs:null,failures:0,successes:0});
export interface ExternalPolicy {failureCount:number; recoveryCount:number; maxGapMs:number}
export function advanceExternalState(previous:ExternalState, observation:ExternalObservation, policy:ExternalPolicy):
  {state:ExternalState; event:'opened'|'recovered'|null} {
  if (![policy.failureCount,policy.recoveryCount,policy.maxGapMs].every(v=>Number.isSafeInteger(v)&&v>0) ||
      !Number.isSafeInteger(observation.atMs)||observation.atMs<0)
    throw new RangeError('invalid external observation policy');
  if(previous.lastAtMs!==null && observation.atMs<=previous.lastAtMs)
    return {state:{...previous},event:null};
  const contiguous=previous.lastAtMs!==null && observation.atMs-previous.lastAtMs<=policy.maxGapMs;
  const healthy=observation.web==='available' && observation.api==='available' && observation.database==='available';
  const state={active:previous.active,lastAtMs:observation.atMs,
    failures:healthy?0:Math.min(policy.failureCount,(contiguous?previous.failures:0)+1),
    successes:healthy?Math.min(policy.recoveryCount,(contiguous?previous.successes:0)+1):0};
  if(!state.active && state.failures>=policy.failureCount) {
    state.active=true;return {state,event:'opened'};
  }
  if(state.active && state.successes>=policy.recoveryCount) {
    state.active=false;return {state,event:'recovered'};
  }
  return {state,event:null};
}
