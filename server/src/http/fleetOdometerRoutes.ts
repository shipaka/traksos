import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,Raw,type AuthUser,type Ctx,type Router} from './router.ts';
import {FleetOdometerEvidence,type OdometerPhotoValidator} from '../services/fleetOdometerEvidence.ts';

// All operations share an injected durable budget; no in-memory fallback.
// Install only after retention, full decoder and budget policies are approved.
export type OdometerOperation='capability'|'submit'|'list'|'review'|'photo';
export type FleetOdometerOptions={enabled?:boolean;
  budget?:(actor:AuthUser,operation:OdometerOperation)=>Promise<void>;
  validatePhoto?:OdometerPhotoValidator};
export const FLEET_ODOMETER_PATH='/api/vehicles/:vehicleId/odometer';
export const FLEET_ODOMETER_UPLOAD_LIMIT=2_000_000;
export const isFleetOdometerUpload=(method:string,path:string)=>
  method==='POST'&&/^\/api\/vehicles\/[^/]+\/odometer\/?$/.test(path);

const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const upload=z.object({requestKey:uuid,observedAt:z.string().max(30),
  value:z.number().int().min(0).max(100000000),unit:z.enum(['km','mi']),
  photo:z.string().min(1000).max(1900100)}).strict();
const note=z.string().trim().min(1).max(500);
const review=z.discriminatedUnion('action',[
  z.object({action:z.literal('reject'),note}).strict(),
  z.object({action:z.literal('confirm'),note,value:z.number().int().min(0).max(100000000),
    unit:z.enum(['km','mi']),continuity:z.enum(['baseline','continuous','reset'])}).strict(),
]);
function noQuery(c:Ctx){if(c.query.toString()!=='')throw bad('validation','Лишние параметры');}
function listLimit(c:Ctx){
  const entries=[...c.query.entries()];
  if(entries.length===0)return 50;
  if(entries.length!==1||entries[0][0]!=='limit'||!/^(?:[1-9][0-9]?|100)$/.test(entries[0][1]))
    throw bad('validation','Проверьте размер списка');
  return Number(entries[0][1]);
}
export function registerFleetOdometerRoutes(r:Router,db:Db,options:FleetOdometerOptions={}){
  if(options.enabled!==true||db.driver!=='pg'||typeof options.budget!=='function'||
    typeof options.validatePhoto!=='function')return false;
  const budget=options.budget,service=new FleetOdometerEvidence(db,options.validatePhoto);
  const scope=async(c:Ctx,operation:OdometerOperation,ownerOnly=false)=>{
    const a=c.user;
    if(!a||a.status!=='active'||!uuid.safeParse(a.id).success)throw forbidden();
    const owner=a.owner_id===null&&a.roles.includes('client')&&!a.roles.includes('driver');
    const driver=a.owner_id!==null&&a.roles.includes('driver');
    if(!owner&&(ownerOnly||!driver))throw forbidden();
    const vehicleId=parse(uuid,c.params.vehicleId);
    await budget(a,operation);
    return {actor:a,vehicleId};
  };
  r.get(FLEET_ODOMETER_PATH+'/capability',true,async(c:Ctx)=>{
    noQuery(c);const {actor,vehicleId}=await scope(c,'capability');
    return service.capability(actor,vehicleId);
  });
  r.post(FLEET_ODOMETER_PATH,true,async(c:Ctx)=>{
    noQuery(c);const {actor,vehicleId}=await scope(c,'submit');
    return service.submit(actor,{...parse(upload,c.body),vehicleId});
  });
  r.get(FLEET_ODOMETER_PATH,true,async(c:Ctx)=>{
    const limit=listLimit(c);const {actor,vehicleId}=await scope(c,'list',true);
    return service.list(actor,{vehicleId,limit});
  });
  r.post(FLEET_ODOMETER_PATH+'/:evidenceId/review',true,async(c:Ctx)=>{
    noQuery(c);const {actor,vehicleId}=await scope(c,'review',true);
    return service.review(actor,{...parse(review,c.body),vehicleId,evidenceId:parse(uuid,c.params.evidenceId)});
  });
  r.get(FLEET_ODOMETER_PATH+'/:evidenceId/photo',true,async(c:Ctx)=>{
    noQuery(c);const {actor,vehicleId}=await scope(c,'photo',true);
    const file=await service.photo(actor,{vehicleId,evidenceId:parse(uuid,c.params.evidenceId)});
    return new Raw(file.mime,file.body,{'content-disposition':'inline','content-security-policy':"default-src 'none'; sandbox"});
  });
  return true;
}
