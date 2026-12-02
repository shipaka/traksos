import type {AuthService} from '../services/auth.ts';
import type {OrderContactDriverInbox} from '../services/orderContactDriverInbox.ts';
import {sha256} from '../util.ts';
import {Router,notFound,HttpError,type AuthUser,type Ctx} from './router.ts';
const id=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const driver=(u:AuthUser|null):u is AuthUser=>!!u&&id(u.id)&&id(u.owner_id)&&
  u.status==='active'&&u.roles.length===1&&u.roles[0]==='driver';
const path='/api/me/contact-driver-invitations';
/** No generic order access, query parameters, owner ID, address or phone. */
export function registerOrderContactDriverInbox(router:Router,auth:Pick<AuthService,'authenticate'>,inbox:OrderContactDriverInbox){
  if(router.match('GET',path))throw Error('contact inbox route already registered');
  router.get(path,true,async(c:Ctx)=>{
    const token=typeof c.headers.authorization==='string'?/^Bearer ([A-Za-z0-9_-]{43})$/.exec(c.headers.authorization)?.[1]:undefined;
    if(!token||c.query.toString()!==''||c.rawBody!==''||!driver(c.user))throw notFound();
    const u=await auth.authenticate(token);
    if(!driver(u)||u.id!==c.user.id||u.owner_id!==c.user.owner_id)throw notFound();
    const rows=await inbox.read({userId:u.id,sessionHash:sha256(token)});
    const last=await auth.authenticate(token);
    if(!rows||!driver(last)||last.id!==u.id||last.owner_id!==u.owner_id)
      throw new HttpError(503,'contact_unavailable','Приглашения недоступны. Обновите список.');
    return {items:rows};
  });
}
