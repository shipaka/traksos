import type { LeaseRevision } from './fleetLeaseDeadline.js';

// Internal boundary for the single future canonical P12-06 contract source.
// This does not establish identity, document authenticity, ownership or financial ACL.
export type Responsibility = 'asset_owner'|'fleet'|'shared'|'unknown';
export type LeaseContractEvidence = LeaseRevision & {
  vehicleEpoch:string; assetOwnerPartyId:string; fleetPartyId:string;
  startOn:string|null; documentRevisionId:string|null;
  maintenance:Responsibility; repair:Responsibility;
};
export type ContractEvidenceInput = {
  organizationId:string; authorityEpoch:string;
  coverage:'complete'|'partial';
  currentVehicles:ReadonlyMap<string,string>;
  rows:readonly LeaseContractEvidence[];
};
export type ContractEvidenceResult =
  | {status:'unavailable'; revisions:[]; responsibilities:[]}
  | {status:'complete'; revisions:LeaseRevision[]; responsibilities:{
      contractId:string; vehicleId:string; revision:number;
      maintenance:Responsibility; repair:Responsibility;
    }[]};
const denied=():ContractEvidenceResult=>({status:'unavailable',revisions:[],responsibilities:[]});
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
function date(x:unknown):x is string {
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x)||x.startsWith('0000'))return false;
  const n=Date.parse(x+'T00:00:00.000Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===x;
}
const responsibility=(x:unknown):x is Responsibility=>
  x==='asset_owner'||x==='fleet'||x==='shared'||x==='unknown';

// Caller MUST establish an authorized, immutable, complete snapshot under the
// canonical lock. verifyDocument must bind the entire exact revision (including
// parties, periods, responsibilities, vehicle and both authority epochs).
// An asserted document ID alone is never confirmation.
export function projectLeaseContractEvidence(input:ContractEvidenceInput,
  verifyDocument:(row:Readonly<LeaseContractEvidence>)=>boolean):ContractEvidenceResult {
  try {
    if(!input||!id(input.organizationId)||!id(input.authorityEpoch)||
      input.coverage!=='complete'||!Array.isArray(input.rows)||input.rows.length>5000||
      typeof verifyDocument!=='function'||!input.currentVehicles||
      typeof input.currentVehicles.get!=='function')return denied();
    const groups=new Map<string,LeaseContractEvidence[]>();
    for(const row of input.rows){
      if(!row||row.organizationId!==input.organizationId||row.authorityEpoch!==input.authorityEpoch||
        !id(row.contractId)||!id(row.vehicleId)||!id(row.vehicleEpoch)||
        input.currentVehicles.get(row.vehicleId)!==row.vehicleEpoch||
        !id(row.assetOwnerPartyId)||!id(row.fleetPartyId)||row.assetOwnerPartyId===row.fleetPartyId||
        (row.kind!=='rental'&&row.kind!=='leasing')||
        !Number.isSafeInteger(row.revision)||row.revision<1||
        !['confirmed','unconfirmed','ended'].includes(row.state)||
        !(row.startOn===null||date(row.startOn))||!(row.endOn===null||date(row.endOn))||
        (row.startOn!==null&&row.endOn!==null&&row.startOn>row.endOn)||
        !(row.documentRevisionId===null||id(row.documentRevisionId))||
        !responsibility(row.maintenance)||!responsibility(row.repair))return denied();
      const group=groups.get(row.contractId)||[];
      group.push({...row});
      groups.set(row.contractId,group);
    }
    const revisions:LeaseRevision[]=[];
    const responsibilities:Extract<ContractEvidenceResult,{status:'complete'}>['responsibilities']=[];
    for(const [contractId,group] of [...groups.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0)){
      group.sort((a,b)=>a.revision-b.revision);
      const first=group[0]!;
      let previous:LeaseContractEvidence|undefined;
      for(const row of group){
        // No gaps, duplicate revisions, identity changes or resurrection of an ended contract.
        if(row.revision!==(previous?previous.revision+1:1)||row.vehicleId!==first.vehicleId||
          row.vehicleEpoch!==first.vehicleEpoch||row.kind!==first.kind||
          row.assetOwnerPartyId!==first.assetOwnerPartyId||row.fleetPartyId!==first.fleetPartyId||
          previous?.state==='ended')return denied();
        if(row.state!=='unconfirmed'){
          if(row.startOn===null||row.documentRevisionId===null||
            (row.state==='ended'&&row.endOn===null)||
            verifyDocument(Object.freeze({...row}))!==true)return denied();
        }else if(row.maintenance!=='unknown'||row.repair!=='unknown'){
          // An unconfirmed proposal must not silently carry effective responsibilities.
          return denied();
        }
        // Strip all party IDs, document references, vehicle epoch and unconfirmed dates.
        revisions.push({organizationId:row.organizationId,authorityEpoch:row.authorityEpoch,
          contractId,vehicleId:row.vehicleId,kind:row.kind,revision:row.revision,
          state:row.state,endOn:row.state==='unconfirmed'?null:row.endOn});
        previous=row;
      }
      const last=group[group.length-1]!;
      if(last.state!=='ended')responsibilities.push({contractId,vehicleId:last.vehicleId,
        revision:last.revision,maintenance:last.maintenance,repair:last.repair});
    }
    return {status:'complete',revisions,responsibilities};
  }catch{return denied();}
}
