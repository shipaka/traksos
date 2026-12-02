export type LeaseReminderReleasePin=Readonly<{
  deploymentRevision:string;approvalEpoch:string;database:string;schema:string;runtimeRole:string;
}>;
export type LeaseReminderReleaseApproval=LeaseReminderReleasePin&{expiresAtMs:number};
export interface LeaseReminderReleaseAuthority{
  /** Trusted host-owned current release state; no request/user input. */
  current():LeaseReminderReleaseApproval|null;
  /** Independent attestation of remaining canonical/DDL/role/clock/CI
   * acceptance, exact deployed revision and approved operational policy.
   * Must not infer approval from the three local catalog checks alone. */
  verify(pin:LeaseReminderReleasePin):Promise<boolean>;
}
type Check=()=>Promise<boolean>;
type Clock=()=>number;
const name=(v:unknown):v is string=>typeof v==='string'&&/^[a-z_][a-z0-9_]{0,62}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{40}$/.test(v);
const epoch=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createLeaseReminderReleaseGate(pin:LeaseReminderReleasePin,authority:LeaseReminderReleaseAuthority,
  checks:Readonly<{storage:Check;uniqueness:Check;grantIntegrity:Check}>,now:Clock=Date.now){
  if(!pin||!sha(pin.deploymentRevision)||!epoch(pin.approvalEpoch)||!name(pin.database)||
    !name(pin.schema)||!name(pin.runtimeRole)||typeof authority?.current!=='function'||
    typeof authority?.verify!=='function'||typeof checks?.storage!=='function'||
    typeof checks?.uniqueness!=='function'||typeof checks?.grantIntegrity!=='function'||typeof now!=='function')
    throw Error('lease reminder release gate configuration');
  const p=Object.freeze({...pin});
  const current=authority.current.bind(authority),verify=authority.verify.bind(authority);
  const local=[checks.storage,checks.uniqueness,checks.grantIntegrity];
  let admitted=false,retired=false,busy=false,lastTime=-1,approvedExpiry:number|null=null;
  function eligible(){
    if(retired)return false;
    try{
      const t=now();
      if(!Number.isSafeInteger(t)||t<0||t<lastTime){retired=true;return false;}
      lastTime=t;
      const a=current();
      const ok=!!a&&a.deploymentRevision===p.deploymentRevision&&a.approvalEpoch===p.approvalEpoch&&
        a.database===p.database&&a.schema===p.schema&&a.runtimeRole===p.runtimeRole&&
        Number.isSafeInteger(a.expiresAtMs)&&a.expiresAtMs>t&&
        (approvedExpiry===null||approvedExpiry===a.expiresAtMs);
      // Once a concrete approval is observed it cannot be replaced or
      // extended within this host instance, even after a failed preflight.
      if(ok){approvedExpiry=a!.expiresAtMs;return true;}
    }catch{/* deny */}
    if(approvedExpiry!==null||admitted)retired=true;
    return false;
  }
  async function preflight():Promise<boolean>{
    if(busy||admitted||!eligible())return false;
    busy=true;
    try{
      for(const check of local){
        if(!eligible()||await check()!==true||!eligible())return false;
      }
      if(await verify(p)!==true||!eligible())return false;
      admitted=true;
      return true;
    }catch{return false;}
    finally{busy=false;}
  }
  return {
    preflight,
    // AH calls this before admission; only AH's running state may actually
    // invoke the worker. Deployment also applies the admitted-only fence.
    stillReady:eligible,
    allowedToRun:()=>admitted&&eligible(),
    retire(){retired=true;}
  };
}
