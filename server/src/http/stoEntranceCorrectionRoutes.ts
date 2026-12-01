import { bad, type Router, type AuthedCtx } from './router.ts';
import { isEntranceUuid } from '../domain/stoEntranceCorrection.ts';
import { isDirectoryEntranceId } from '../services/stoDirectoryEntranceSource.ts';
import type { StoEntranceCorrections } from '../services/stoEntranceCorrections.ts';

function body(value:unknown,keys:string[]):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||!Object.keys(value).every(k=>keys.includes(k)))
    throw bad('entrance_body','Проверьте поля формы');
  return value as Record<string,unknown>;
}
/** Explicit candidate registrar, mounted only by injected feature dependencies. */
export function registerStoEntranceCorrectionRoutes(r:Router,service:StoEntranceCorrections,enabled=false,directoryEnabled=false){
  if(!enabled)return;
  r.post('/api/services/:id/entrance-corrections',['client','driver'],(c:AuthedCtx)=>{
    if(!isEntranceUuid(c.params.id))throw bad('entrance_target','Некорректный идентификатор СТО');
    const b=body(c.body,['requestId','proposal']);
    if(typeof b.requestId!=='string')throw bad('entrance_request','Укажите ключ отправки');
    return service.submit(c.user,c.params.id,b.requestId,b.proposal);
  });
  r.get('/api/services/:id/entrance-corrections',['client','driver'],(c:AuthedCtx)=>{
    if(!isEntranceUuid(c.params.id))throw bad('entrance_target','Некорректный идентификатор СТО');
    return service.mine(c.user,c.params.id);
  });
  if(directoryEnabled){
    const checked=(id:string)=>{if(!isDirectoryEntranceId(id))throw bad('entrance_target','Некорректный идентификатор справочника');return id;};
    r.get('/api/sto-directory/:id/entrance-correction-capability',['client','driver'],(c:AuthedCtx)=>
      service.directoryCapability(c.user,checked(c.params.id)));
    r.post('/api/sto-directory/:id/entrance-corrections',['client','driver'],(c:AuthedCtx)=>{
      const id=checked(c.params.id),b=body(c.body,['requestId','proposal']);
      if(typeof b.requestId!=='string')throw bad('entrance_request','Укажите ключ отправки');
      return service.submit(c.user,id,b.requestId,b.proposal);
    });
    r.get('/api/sto-directory/:id/entrance-corrections',['client','driver'],(c:AuthedCtx)=>
      service.mine(c.user,checked(c.params.id)));
  }
  r.get('/api/admin/service-entrance-corrections',['admin','moderator'],(c:AuthedCtx)=>{
    const status=c.query.get('status')??'pending';
    if(status!=='pending'&&status!=='approved'&&status!=='rejected'&&status!=='stale')
      throw bad('entrance_status','Неизвестный статус');
    const createdAt=c.query.get('afterAt'),id=c.query.get('afterId');
    if((createdAt===null)!==(id===null))throw bad('entrance_cursor','Некорректная страница');
    return service.queue(c.user,c.query.get('centerId'),status,createdAt!==null&&id!==null?{createdAt,id}:undefined);
  });
  r.post('/api/admin/service-entrance-corrections/:id/decision',['admin','moderator'],(c:AuthedCtx)=>
    service.decide(c.user,c.params.id,c.body));
}
