import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type AuthedCtx,type Router} from './router.ts';
import {vehicleMaintenancePassportCapability} from '../services/vehicleMaintenancePassportCapability.ts';
import {VehicleMaintenancePassport} from '../services/vehicleMaintenancePassport.ts';

const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const source=z.enum(['order','booking']);
const limit=z.string().regex(/^(?:[1-9][0-9]?|100)$/).transform(Number);
const listKeys=new Set(['limit','cursorAt','cursorSource','cursorId']);

// Unknown or repeated parameters must not silently alter the requested scope.
function queryValues(query:URLSearchParams,allowed:ReadonlySet<string>){
  const values:Record<string,string>={};
  for(const [key,value] of query.entries()){
    if(!allowed.has(key)||Object.prototype.hasOwnProperty.call(values,key))
      throw bad('validation','Проверьте параметры истории');
    values[key]=value;
  }
  return values;
}

export function registerVehicleMaintenancePassportRoutes(r:Router,db:Db,options:{enabled?:boolean}={}){
  if(options.enabled!==true||db.driver!=='pg')return false;
  const passport=new VehicleMaintenancePassport(db);
  r.get('/api/vehicles/:vehicleId/maintenance-passport/capability',true,async(c:AuthedCtx)=>{
    queryValues(c.query,new Set());
    const vehicleId=parse(uuid,c.params.vehicleId);
    return vehicleMaintenancePassportCapability(db,true,c.user,vehicleId);
  });
  const owner=(c:AuthedCtx)=>{
    if(!c.user||c.user.status!=='active'||c.user.owner_id!==null||
      !c.user.roles.includes('client')||c.user.roles.includes('driver'))
      throw forbidden('Паспорт обслуживания доступен владельцу автопарка');
  };
  r.get('/api/vehicles/:vehicleId/maintenance-passport',true,(c:AuthedCtx)=>{
    owner(c);
    const vehicleId=parse(uuid,c.params.vehicleId);
    const q=queryValues(c.query,listKeys);
    const cursorCount=['cursorAt','cursorSource','cursorId'].filter(k=>q[k]!==undefined).length;
    if(cursorCount!==0&&cursorCount!==3)throw bad('validation','Неполный курсор истории');
    return passport.read(c.user,{vehicleId,
      limit:q.limit===undefined?undefined:parse(limit,q.limit),
      cursor:cursorCount===3?{at:q.cursorAt,source:parse(source,q.cursorSource),id:parse(uuid,q.cursorId)}:undefined});
  });
  r.get('/api/vehicles/:vehicleId/maintenance-passport/:source/:id',true,(c:AuthedCtx)=>{
    owner(c);
    queryValues(c.query,new Set());
    return passport.detail(c.user,{vehicleId:parse(uuid,c.params.vehicleId),
      source:parse(source,c.params.source),id:parse(uuid,c.params.id)});
  });
  return true;
}
