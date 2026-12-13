import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {parse,type Router,type AuthedCtx} from './router.ts';
import {PlatformStaffCabinetPilot} from '../services/platformStaffCabinetPilot.ts';
type Live={live(ids:string[],event:Record<string,unknown>):void};
const role=z.enum(['accountant','analyst','advertiser']);
const id=z.string().uuid();
const pageNumber=z.coerce.number().int().min(1).max(1000);
const root='/api/platform-staff/cabinet';
export function registerPlatformStaffCabinetPilotRoutes(r:Router,db:Db,requested:boolean,notifier:Live){
  const enabled=requested&&db.driver==='pg';
  const service=new PlatformStaffCabinetPilot(db);
  r.get(root,true,(c:AuthedCtx)=>enabled?service.discover(c.user):{enabled:false,canManage:false,assignments:[]});
  if(!enabled)return false;
  const signal=(a:string,b:string)=>notifier.live([a,b],{type:'platform_staff_cabinet'});
  r.get(root+'/manage',true,(c:AuthedCtx)=>{
    const page=c.query.get('page');
    return page===null?service.list(c.user):service.listPage(c.user,parse(pageNumber,page));
  });
  r.post(root+'/invite',true,async(c:AuthedCtx)=>{
    const b=parse(z.object({phone:z.string().min(7).max(30),role}).strict(),c.body);
    const out=await service.invite(c.user,b.phone,b.role);signal(c.user.id,out.recipientId);return out.assignment;
  });
  r.post(root+'/:id/accept',true,async(c:AuthedCtx)=>{
    const out=await service.accept(c.user,parse(id,c.params.id));signal(c.user.id,out.recipientId);return out.assignment;
  });
  r.post(root+'/:id/end',true,async(c:AuthedCtx)=>{
    const out=await service.end(c.user,parse(id,c.params.id));signal(c.user.id,out.recipientId);return {ended:true};
  });
  r.get(root+'/:id/report/:role',true,(c:AuthedCtx)=>service.report(c.user,parse(id,c.params.id),parse(role,c.params.role)));
  return true;
}
