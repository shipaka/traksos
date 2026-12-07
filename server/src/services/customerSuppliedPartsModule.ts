import type {Db} from '../db/index.ts';
import {Router,forbidden,notFound,HttpError,type AuthedCtx} from '../http/router.ts';
import type {AuthService} from './auth.ts';
import {sha256} from '../util.ts';
import {createCustomerPartsAuthority} from './customerSuppliedPartsAuthority.ts';
import {PgCustomerPartsGenerations} from './customerSuppliedPartsGenerations.ts';
import {CustomerSuppliedPartsStore} from './customerSuppliedPartsStore.ts';
import {CustomerSuppliedPartsPhotos,PgCustomerPartsPhotoEvidence} from './customerSuppliedPartsPhotos.ts';
import {PgCustomerPartsIngressAdmission} from './customerSuppliedPartsIngressAdmission.ts';
import {PgCustomerPartsAdmission} from './customerSuppliedPartsAdmission.ts';
import {BoundedCustomerPartsJpegSanitizer,parseCustomerPartsKeyring} from './customerSuppliedPartsPhotoRuntime.ts';
import {approvedCustomerPartsRelease,inspectCustomerPartsCatalog,type CustomerPartsReleaseEvidence} from './customerSuppliedPartsReadiness.ts';
import {registerCustomerSuppliedPartsRoutes} from '../http/customerSuppliedPartsRoutes.ts';
import {registerCustomerPartsPhotoRoutes} from '../http/customerSuppliedPartsPhotoRoutes.ts';

type Options={
  db:Db;auth:Pick<AuthService,'authenticate'>;sandbox:boolean;
  evidence:()=>CustomerPartsReleaseEvidence|null;
  interpreter:string;keyringSecret:string;ingressKey?:Buffer;
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Candidate composition. Missing release evidence means no routes mounted.
 * No environment switch, implicit secret fallback or automatic registration.
 * Caller must perform pre-parser integration and real readiness review first. */
export async function prepareCustomerSuppliedPartsModule(o:Options){
  const approved=()=>o.sandbox===false&&o.db.driver==='pg'&&approvedCustomerPartsRelease(o.evidence());
  if(!approved()||!await inspectCustomerPartsCatalog(o.db)||!approved())return null;
  let keys,sanitizer,ingress;
  try{
    keys=parseCustomerPartsKeyring(o.keyringSecret);
    sanitizer=new BoundedCustomerPartsJpegSanitizer(o.interpreter);
    if(!o.ingressKey)return null;
    ingress=new PgCustomerPartsIngressAdmission(o.db,approved,o.ingressKey);
  }catch{return null;}
  const authority=createCustomerPartsAuthority(new PgCustomerPartsGenerations(),new PgCustomerPartsPhotoEvidence());
  const store=new CustomerSuppliedPartsStore(o.db,authority);
  const photos=new CustomerSuppliedPartsPhotos(o.db,authority,sanitizer,keys);
  const gate=new PgCustomerPartsAdmission(o.db,approved);
  let mounted=false;
  return {
    enabled:approved,
    /** Only call with canonical trusted network identity from root proxy policy. */
    ingressForTrustedNetwork:(ip:string)=>ingress.forTrustedNetwork(ip),
    /** Explicit single registration on the real router, not a second router. */
    register(router:Router){
      if(mounted||!approved())throw Error('customer parts registration unavailable');
      const path='/api/orders/:id/customer-parts/capability';
      router.get(path,true,async(ctx:AuthedCtx)=>{
        if(!approved())throw notFound();
        const token=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(typeof ctx.headers.authorization==='string'?ctx.headers.authorization:'')?.[1];
        if(!token||!uuid.test(ctx.params.id)||!ctx.user||ctx.query.toString())throw forbidden();
        const user=await o.auth.authenticate(token);
        if(!user||user.id!==ctx.user.id||user.status!=='active'||user.roles.length!==1||
          !['client','driver','master'].includes(user.roles[0]))throw forbidden();
        const actor={userId:user.id,sessionHash:sha256(token)};
        if(await gate.admit(actor,ctx.params.id,'read')!==true)throw new HttpError(429,'customer_parts_limit');
        const allowed=await o.db.tx(async q=>{
          await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))',['customer-parts:'+ctx.params.id]);
          const p=await authority.authorize(q,actor,ctx.params.id);
          return !!p&&p.actorId===actor.userId&&p.binding.orderId===ctx.params.id&&
            (user.roles[0]==='master'?p.canReview&&p.role==='performer':p.canReplace&&p.role===user.roles[0]);
        });
        const last=await o.auth.authenticate(token);
        if(!approved()||!allowed||!last||last.id!==user.id||last.status!=='active'||last.roles.length!==1||last.roles[0]!==user.roles[0])throw forbidden();
        return {available:true,photosAvailable:true,role:user.roles[0]==='master'?'performer':'client'};
      });
      registerCustomerSuppliedPartsRoutes(router,o.auth,store,gate);
      registerCustomerPartsPhotoRoutes(router,o.auth,photos,gate);
      mounted=true;
    }
  };
}
