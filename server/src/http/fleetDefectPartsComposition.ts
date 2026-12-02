import {createHash} from 'node:crypto';
import type {Db,Queryable,Row} from '../db/index.ts';
import {HttpError,type Router} from './router.ts';
import {registerFleetDefectPartsRoutes,type DefectPartsHttpProvider} from './fleetDefectPartsRoutes.ts';
import type {AuthService} from '../services/auth.ts';
import type {DefectOrganizationAuthorizer,DefectOrganizationRequest,DefectOrganizationGrant} from '../services/fleetOrganizationDefectRead.ts';
import {FleetDefectPartsHttpProvider} from '../services/fleetDefectPartsHttpProvider.ts';
import {FleetDefectPartsSessionAuthority} from '../services/fleetDefectPartsSessionAuthority.ts';
import {FleetDefectPartsSourceVersion} from '../services/fleetDefectPartsSourceVersion.ts';
import {FleetDefectPartsOrganizationPolicy} from '../services/fleetDefectPartsOrganizationPolicy.ts';

type Policy=ConstructorParameters<typeof FleetDefectPartsSessionAuthority>[0];
type Actor=Parameters<DefectPartsHttpProvider['read']>[0];
type Scope=Parameters<DefectPartsHttpProvider['read']>[2];
type Operation=Parameters<DefectPartsHttpProvider['canDisclose']>[4];
type Budget=Readonly<{queries:number;returnedRows:number}>;
type Admission=(request:Readonly<{actorId:string;sessionHash:string;scope:Scope;
  operation:Operation;phase:'execute'|'disclose'}>)=>Promise<boolean>;
type Dependencies=Readonly<{db:Pick<Db,'driver'>;authorizer:DefectOrganizationAuthorizer;
  policy:Policy;admit:Admission;budget:Budget}>;
const exhausted=()=>new HttpError(503,'defect_parts_budget_exhausted','Операция временно недоступна');
function validBudget(b:Budget){
  return Number.isSafeInteger(b.queries)&&b.queries>=1&&b.queries<=1024&&
    Number.isSafeInteger(b.returnedRows)&&b.returnedRows>=1&&b.returnedRows<=250000;
}
// Budget applies to callback work, including policy reads and transaction
// retries. Canonical outer lock acquisition remains the host's responsibility.
export function budgetDefectPartsAuthorizer(authorizer:DefectOrganizationAuthorizer,limits:Budget):DefectOrganizationAuthorizer{
  if(!validBudget(limits))throw new Error('invalid_defect_parts_budget');
  const budget={...limits};
  return {async withAccess<T>(request:DefectOrganizationRequest,
    fn:(q:Queryable,g:DefectOrganizationGrant)=>Promise<T>){
    let queries=0,rows=0,failed=false;
    const reserve=()=>{if(failed||++queries>budget.queries){failed=true;throw exhausted();}};
    const charge=(n:number)=>{rows+=n;if(rows>budget.returnedRows){failed=true;throw exhausted();}};
    return authorizer.withAccess(request,async(q,g)=>{
      const scoped:Queryable={
        async query<R=Row>(sql:string,params?:unknown[]){
          reserve();const result=await q.query<R>(sql,params);charge(result.length);return result;
        },
        async one<R=Row>(sql:string,params?:unknown[]){
          reserve();const result=await q.one<R>(sql,params);charge(result===null?0:1);return result;
        },
      };
      const result=await fn(scoped,g);
      if(failed)throw exhausted(); // provider cannot swallow a budget failure and commit
      return result;
    });
  }};
}

export function registerFleetDefectPartsComposition(r:Router,options:{
  enabled?:boolean;auth:Pick<AuthService,'authenticate'>;dependencies?:Dependencies;
}):boolean{
  const d=options.dependencies;
  if(options.enabled!==true||!d||d.db.driver!=='pg'||!validBudget(d.budget))return false;
  const policy=new FleetDefectPartsSessionAuthority(new FleetDefectPartsSourceVersion(
    new FleetDefectPartsOrganizationPolicy(d.policy)));
  const inner=new FleetDefectPartsHttpProvider(budgetDefectPartsAuthorizer(d.authorizer,d.budget),policy);
  async function gate(a:Actor,t:string,s:Scope,operation:Operation,phase:'execute'|'disclose'){
    if(a.status!=='active'||! /^[A-Za-z0-9_-]{20,256}$/.test(t))throw new HttpError(403,'forbidden');
    const sessionHash=createHash('sha256').update(t,'utf8').digest('hex');
    if(await d!.admit(Object.freeze({actorId:a.id,sessionHash,scope:Object.freeze({...s}),operation,phase}))!==true)
      throw new HttpError(429,'defect_parts_admission_denied','Операция временно недоступна');
  }
  const provider:DefectPartsHttpProvider={
    async read(a,t,s,b){await gate(a,t,s,'read','execute');return inner.read(a,t,s,b);},
    async append(a,t,s,b){await gate(a,t,s,'append','execute');return inner.append(a,t,s,b);},
    async receipts(a,t,s,b){await gate(a,t,s,'receipt','execute');return inner.receipts(a,t,s,b);},
    async canDisclose(a,t,s,f,op){await gate(a,t,s,op,'disclose');return inner.canDisclose(a,t,s,f,op);},
  };
  registerFleetDefectPartsRoutes(r,{enabled:true,auth:options.auth,provider});
  return true;
}
