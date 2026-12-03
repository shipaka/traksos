import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {parseStaffDirectoryQuery} from '../domain/platformStaffDirectoryQuery.ts';
import {PlatformStaffCabinetPilot} from '../services/platformStaffCabinetPilot.ts';
import {bindStaffSession} from '../services/platformStaffSession.ts';
import {parseStaffLedgerWindow} from '../services/platformStaffLedgerDaily.ts';
type Live={live(ids:string[],event:Record<string,unknown>):void};
const role=z.enum(['accountant','analyst','advertiser']);
const id=z.string().uuid();
const root='/api/platform-staff/cabinet';
const noQuery=(c:AuthedCtx)=>{if(c.query.toString())throw bad('invalid_staff_query','Лишние параметры запроса');};
const emptyCommand=z.object({}).strict();
const actor=(c:AuthedCtx)=>bindStaffSession(c.user,c.headers.authorization);
export function registerPlatformStaffCabinetPilotRoutes(r:Router,db:Db,requested:boolean,notifier:Live){
  const enabled=requested&&db.driver==='pg';
  const service=new PlatformStaffCabinetPilot(db);
  r.get(root,true,(c:AuthedCtx)=>{noQuery(c);return enabled?service.discover(actor(c)):{enabled:false,canManage:false,assignments:[]};});
  if(!enabled)return false;
  const signal=(a:string,b:string)=>notifier.live([a,b],{type:'platform_staff_cabinet'});
  r.get(root+'/manage',true,(c:AuthedCtx)=>service.list(actor(c),parseStaffDirectoryQuery(c.query)));
  r.get(root+'/manage/summary',true,(c:AuthedCtx)=>{noQuery(c);return service.ownerOverview(actor(c));});
  r.get(root+'/manage/:id/history',true,(c:AuthedCtx)=>{noQuery(c);return service.ownerHistory(actor(c),parse(id,c.params.id));});
  r.post(root+'/invite',true,async(c:AuthedCtx)=>{
    noQuery(c);
    const b=parse(z.object({phone:z.string().min(7).max(30),role}).strict(),c.body);
    const out=await service.invite(actor(c),b.phone,b.role);signal(c.user.id,out.recipientId);return out.assignment;
  });
  r.post(root+'/:id/accept',true,async(c:AuthedCtx)=>{
    noQuery(c);parse(emptyCommand,c.body);
    const out=await service.accept(actor(c),parse(id,c.params.id));signal(c.user.id,out.recipientId);return out.assignment;
  });
  r.post(root+'/:id/end',true,async(c:AuthedCtx)=>{
    noQuery(c);parse(emptyCommand,c.body);
    const out=await service.end(actor(c),parse(id,c.params.id));signal(c.user.id,out.recipientId);return {ended:true};
  });
  r.get(root+'/:id/report/accountant/ledger',true,(c:AuthedCtx)=>{noQuery(c);return service.accountantLedger(actor(c),parse(id,c.params.id));});
  r.get(root+'/:id/report/accountant/ledger-daily/:window',true,(c:AuthedCtx)=>{noQuery(c);return service.accountantLedgerDaily(actor(c),parse(id,c.params.id),parseStaffLedgerWindow(c.params.window));});
  r.get(root+'/:id/report/:role',true,(c:AuthedCtx)=>{noQuery(c);return service.report(actor(c),parse(id,c.params.id),parse(role,c.params.role));});
  return true;
}
