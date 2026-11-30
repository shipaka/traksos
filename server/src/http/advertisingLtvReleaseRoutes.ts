import type {Db} from '../db/index.ts';
import {bad,forbidden,HttpError,type AuthedCtx,type Router} from './router.ts';
import type {AuthService} from '../services/auth.ts';
import {createApprovedLtvReleaseReader} from '../services/advertisingLtvApprovedRelease.ts';

const path='/api/admin/advertising/observed-ltv';
const permanentAdmin=`select id from users where id=$1 and status='active'
  and 'admin'=any(roles) and owner_id is null and deleted_at is null
  and delete_requested_at is null and admin_preview_until is null`;

/** Unmounted registrar. Default off; no HTTP-supplied policy, report dates,
 * threshold or release ID. Only a deployment-owned pre-reviewed artifact
 * may be supplied. Never wire this to a live report or exact calculation. */
export function registerAdvertisingLtvReleaseRoutes(r:Router,db:Db,
  auth:Pick<AuthService,'authenticate'>,config?:Readonly<{enabled:boolean;approvedRelease:unknown}>,
  now:()=>Date=()=>new Date()){
  const enabled=config?.enabled===true&&db.driver==='pg';
  const read=enabled?createApprovedLtvReleaseReader(config?.approvedRelease,now):()=>null;
  async function check(c:AuthedCtx){
    if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
    if(c.user.status!=='active'||c.user.owner_id||!c.user.roles.includes('admin'))throw forbidden();
    const header=c.req.headers.authorization;
    const token=typeof header==='string'&&header.startsWith('Bearer ')?header.slice(7):null;
    const live=await auth.authenticate(token);
    if(!live||live.id!==c.user.id)throw new HttpError(401,'unauthorized','Нужно войти заново');
    if(live.status!=='active'||live.owner_id||!live.roles.includes('admin')||
      !await db.one<{id:string}>(permanentAdmin,[live.id]))throw forbidden();
  }
  r.get(path+'/capability',['admin'],async(c:AuthedCtx)=>{
    await check(c);
    return {enabled:enabled&&read()!==null};
  });
  r.get(path,['admin'],async(c:AuthedCtx)=>{
    await check(c);
    if(!enabled)throw forbidden('Отчёт не подключён');
    const report=read();
    if(!report)throw new HttpError(503,'ltv_release_unavailable','Утверждённый отчёт недоступен');
    await check(c);
    // Expiration or revocation observed before returning prevents release.
    if(read()===null)throw new HttpError(503,'ltv_release_unavailable','Утверждённый отчёт недоступен');
    return report;
  });
}
