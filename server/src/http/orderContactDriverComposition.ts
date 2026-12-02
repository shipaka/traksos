import type {Db,Queryable} from '../db/index.ts';
import type {Router} from './router.ts';
import type {AuthService} from '../services/auth.ts';
import {createOrderContactEpochAuthority} from '../services/orderContactEpoch.ts';
import {createOrderContactDriverAuthority} from '../services/orderContactDriverAuthority.ts';
import {OrderContactLifecycle} from '../services/orderContactLifecycle.ts';
import {OrderContactDriverView} from '../services/orderContactDriverView.ts';
import {createOrderContactDriverBudget,type ContactBudgetCaps} from '../services/orderContactDriverBudget.ts';
import {createOrderContactDriverDisclosure} from '../services/orderContactDriverDisclosure.ts';
import {registerOrderContactDriverRoutes} from './orderContactDriverRoutes.ts';
import {OrderContactDriverInbox,type ContactInboxCaps} from '../services/orderContactDriverInbox.ts';
import {registerOrderContactDriverInbox} from './orderContactDriverInboxRoutes.ts';

export type PilotConfig={
  enabled?:boolean;
  db:Db;auth:Pick<AuthService,'authenticate'>;
  caps:ContactBudgetCaps;identityKey:Buffer;inboxCaps?:ContactInboxCaps;
  /** Must independently verify actual DB schema, writer/ACL/restore fencing,
   * ingress and deployment approval. Never a constant true or request flag. */
  verifiedDeployment(q:Queryable):Promise<boolean>;
};
/** Single composition point for T2–T8. Not called by the app root.
 * The explicit opt-in permits registration, not a bypass of the live gate. */
export function registerOrderContactDriverPilot(router:Router,c:PilotConfig):boolean{
  if(c.enabled!==true)return false;
  if(c.db.driver!=='pg'||typeof c.auth?.authenticate!=='function'||typeof c.verifiedDeployment!=='function')
    throw Error('canonical contact pilot dependencies required');
  const gate=c.verifiedDeployment.bind(c);
  const epoch=createOrderContactEpochAuthority({verifiedDeployment:gate});
  const authority=createOrderContactDriverAuthority(epoch);
  const lifecycle=new OrderContactLifecycle(c.db,authority.lifecycle);
  const view=new OrderContactDriverView(c.db,authority.view,true);
  const budget=createOrderContactDriverBudget(c.db,{caps:c.caps,identityKey:c.identityKey,verifiedDeployment:gate});
  const disclose=createOrderContactDriverDisclosure(c.db,{view,lifecycle:authority.lifecycle,verifiedDeployment:gate});
  const inbox=c.inboxCaps?new OrderContactDriverInbox(c.db,{caps:c.inboxCaps,identityKey:c.identityKey,
    authority:authority.view,verifiedDeployment:gate}):null;
  if(inbox&&router.match('GET','/api/me/contact-driver-invitations'))throw Error('contact inbox route already registered');
  const mounted=registerOrderContactDriverRoutes(router,{enabled:true,auth:c.auth,lifecycle,view,policy:{...budget,disclose}});
  if(mounted&&inbox)registerOrderContactDriverInbox(router,c.auth,inbox);
  return mounted;
}
