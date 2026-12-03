import type {Db,Queryable} from '../db/index.ts';
import type {Router} from './router.ts';
import type {DistantOfferTerms} from '../domain/sosDistantConsent.ts';
import {createDistantAvailability,type DistantExistingAvailability} from '../services/sosDistantAvailability.ts';
import {readApprovedDistantQuote,type CanonicalDistantQuote} from '../services/sosDistantCanonicalQuote.ts';
import {createDistantOfferAuthority} from '../services/sosDistantOfferEvidence.ts';
import {SosDistantOfferStore} from '../services/sosDistantOfferStore.ts';
import {SosDistantPerformerGrant} from '../services/sosDistantPerformerGrant.ts';
import {SosDistantPerformerInbox} from '../services/sosDistantPerformerInbox.ts';
import {SosDistantGrantIssuer} from '../services/sosDistantGrantIssuer.ts';
import {registerSosDistantOfferRoutes} from './sosDistantOfferRoutes.ts';
import {registerDistantPerformerRoutes} from './sosDistantPerformerRoutes.ts';

import {SosDistantExecutionReadiness,type DistantExecutionPolicy} from '../services/sosDistantExecutionReadiness.ts';
import {registerSosDistantExecutionRoutes} from './sosDistantExecutionRoutes.ts';

import {SosDistantBookingPlan,type DistantBookingPlanner} from '../services/sosDistantBookingPlan.ts';

export interface DistantPilotPolicy {
  enabled(q:Queryable):Promise<boolean>;
  // Independently verified and transaction-local evidence. No network or
  // fabricated road estimates here. Actual provider remains a release gate.
  verifyCurrentRoadPlan(q:Queryable,t:DistantOfferTerms):Promise<boolean>;
  authorizeIssue(q:Queryable,t:DistantOfferTerms,quote:CanonicalDistantQuote):Promise<boolean>;
  authorizeRevocation(q:Queryable,t:DistantOfferTerms):Promise<boolean>;
}
export interface DistantPilotOptions {
  isolatedNonproduction:boolean;
  schemaReady:boolean;
  availability:DistantExistingAvailability;
  policy:DistantPilotPolicy;
  executionReview?:DistantExecutionPolicy;
  bookingPlanner?:DistantBookingPlanner;
}
/** Unmounted candidate. Explicitly isolated, default-off; no new setting,
 * no public issuer and no money/assignment execution. Caller must supply
 * real independent policy and independently verified candidate schema. */
export function composeSosDistantPilot(db:Db,options?:DistantPilotOptions){
  if(process.env.NODE_ENV==='production'||db.driver!=='pg'||
    options?.isolatedNonproduction!==true||options.schemaReady!==true)return null;
  const {policy,availability}=options;
  if(!policy||typeof policy.enabled!=='function'||typeof policy.verifyCurrentRoadPlan!=='function'||
    typeof policy.authorizeIssue!=='function'||typeof policy.authorizeRevocation!=='function'||
    !availability||typeof availability.busyWith!=='function'||typeof availability.hasUpcomingReservation!=='function')return null;
  const enabled=async(q:Queryable)=>process.env.NODE_ENV!=='production'&&await policy.enabled(q)===true;
  const availabilityGate=createDistantAvailability(availability);
  const lockAvailability=async(q:Queryable,t:DistantOfferTerms)=>
    await availabilityGate(q,t)===true&&await policy.verifyCurrentRoadPlan(q,t)===true;
  const authority=createDistantOfferAuthority({enabled,lockAvailability,
    readApprovedPrice:async(q,t)=>(await readApprovedDistantQuote(q,t))?.price??null});
  const store=new SosDistantOfferStore(db,authority);
  const service=new SosDistantPerformerGrant(db,store,enabled,async(q,t)=>{
    if(!await lockAvailability(q,t))return null;
    return (await readApprovedDistantQuote(q,t))?.compensation??null;
  });
  const inbox=new SosDistantPerformerInbox(db,enabled);
  const issuer=new SosDistantGrantIssuer(db,{enabled,lockAvailability,
    authorizeIssue:(q,t,quote)=>policy.authorizeIssue(q,t,quote),
    authorizeRevocation:(q,t)=>policy.authorizeRevocation(q,t)});
  const review=options.executionReview;
  const readiness=review&&typeof review.paymentMethodAllowed==='function'&&
    typeof review.verifyCurrentHold==='function'&&typeof review.verifyBookingPolicy==='function'?
    new SosDistantExecutionReadiness(db,authority,review):null;
  const planner=options.bookingPlanner;
  const bookingPlan=readiness&&planner&&typeof planner.readVerifiedPlan==='function'?
    new SosDistantBookingPlan(db,readiness,planner,availability):null;
  return {store,service,inbox,issuer,readiness,bookingPlan,register(router:Router){
    registerSosDistantOfferRoutes(router,{enabled:true,store});
    registerDistantPerformerRoutes(router,{enabled:true,service,inbox});
    if(readiness)registerSosDistantExecutionRoutes(router,{enabled:true,readiness});
  }};
}
