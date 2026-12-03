import type {IncomingMessage} from 'node:http';
import {bad,HttpError} from './router.ts';

export const PLATFORM_STAFF_BODY_LIMIT=1024;
type StaffRoute='read'|'directory'|'invite'|'accept'|'end';
const root='/api/platform-staff/cabinet';
const uuid='[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const action=new RegExp('^'+root+'/'+uuid+'/(accept|end)$');
const report=new RegExp('^'+root+'/'+uuid+'/report/(accountant|analyst|advertiser)$');
const history=new RegExp('^'+root+'/manage/'+uuid+'/history
/** Only this module's endpoints, including its legacy optional trailing slash.
 * Other modules under the same prefix (e.g. observed-ltv) remain independent. */
export function platformStaffRoute(pathname:string):StaffRoute|null{
  const path=pathname.endsWith('/')?pathname.slice(0,-1):pathname;
  if(path===root||path===root+'/manage/summary'||reportShape.test(path)||historyShape.test(path))return 'read';
  if(path===root+'/manage')return 'directory';
  if(path===root+'/invite')return 'invite';
  const m=actionShape.exec(path);return m?m[1] as 'accept'|'end':null;
}
type Request=Pick<IncomingMessage,'method'|'url'|'headers'|'rawHeaders'>;
export function checkPlatformStaffIngress(req:Request,url:URL,route:StaffRoute):void{
  const read=route==='read'||route==='directory';
  if(req.method!==(read?'GET':'POST'))throw bad('staff_method');
  const path=url.pathname;
  const canonical=path===root||path===root+'/manage'||path===root+'/manage/summary'||path===root+'/invite'||action.test(path)||report.test(path)||history.test(path);
  if(!canonical||url.pathname.endsWith('/')||req.url!==url.pathname+url.search||
    (route!=='directory'&&url.search)||Buffer.byteLength(req.url??'','utf8')>2048)
    throw bad('staff_request_target');
  const counts=new Map<string,number>();
  for(let i=0;i<req.rawHeaders.length;i+=2){
    const n=req.rawHeaders[i].toLowerCase();counts.set(n,(counts.get(n)??0)+1);
  }
  for(const name of ['authorization','content-length','content-type','transfer-encoding','content-encoding'])
    if((counts.get(name)??0)>1)throw bad('staff_headers');
  const h=req.headers;
  if(h['transfer-encoding']!==undefined||h['content-encoding']!==undefined)throw bad('staff_framing');
  const len=h['content-length'];
  if(read){if(len!==undefined&&len!=='0')throw bad('staff_body');return;}
  if(typeof len!=='string'||!/^[1-9][0-9]{0,8}$/.test(len))throw bad('staff_body');
  if(Number(len)>PLATFORM_STAFF_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(typeof h['content-type']!=='string'||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type']))
    throw bad('staff_content_type');
}
const ws='[ \\t\\r\\n]*';
const field=(key:string,value:string)=>'"'+key+'"'+ws+':'+ws+'"'+value+'"';
const phone=field('phone','[+0-9() .-]{7,30}');
const role=field('role','(?:accountant|analyst|advertiser)');
const invite=new RegExp('^'+ws+'\\{'+ws+'(?:'+phone+ws+','+ws+role+'|'+role+ws+','+ws+phone+')'+ws+'\\}'+ws+'$');
const empty=new RegExp('^'+ws+'\\{'+ws+'\\}'+ws+'$');
export function checkPlatformStaffBody(route:StaffRoute,raw:string):void{
  if(Buffer.byteLength(raw,'utf8')>PLATFORM_STAFF_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(route==='read'||route==='directory'){if(raw!=='')throw bad('staff_body');return;}
  // Exact literal keys and ASCII values prevent duplicate/escaped names,
  // unexpected nested structures and JSON.parse last-key-wins ambiguity.
  if(!(route==='invite'?invite:empty).test(raw))throw bad('staff_command_body','Проверьте поля формы');
}
);
const actionShape=new RegExp('^'+root+'/[^/]+/(accept|end)
/** Only this module's endpoints, including its legacy optional trailing slash.
 * Other modules under the same prefix (e.g. observed-ltv) remain independent. */
export function platformStaffRoute(pathname:string):StaffRoute|null{
  const path=pathname.endsWith('/')?pathname.slice(0,-1):pathname;
  if(path===root||path===root+'/manage/summary'||report.test(path)||history.test(path))return 'read';
  if(path===root+'/manage')return 'directory';
  if(path===root+'/invite')return 'invite';
  const m=action.exec(path);return m?m[1] as 'accept'|'end':null;
}
type Request=Pick<IncomingMessage,'method'|'url'|'headers'|'rawHeaders'>;
export function checkPlatformStaffIngress(req:Request,url:URL,route:StaffRoute):void{
  const read=route==='read'||route==='directory';
  if(req.method!==(read?'GET':'POST'))throw bad('staff_method');
  if(url.pathname.endsWith('/')||req.url!==url.pathname+url.search||
    (route!=='directory'&&url.search)||Buffer.byteLength(req.url??'','utf8')>2048)
    throw bad('staff_request_target');
  const counts=new Map<string,number>();
  for(let i=0;i<req.rawHeaders.length;i+=2){
    const n=req.rawHeaders[i].toLowerCase();counts.set(n,(counts.get(n)??0)+1);
  }
  for(const name of ['authorization','content-length','content-type','transfer-encoding','content-encoding'])
    if((counts.get(name)??0)>1)throw bad('staff_headers');
  const h=req.headers;
  if(h['transfer-encoding']!==undefined||h['content-encoding']!==undefined)throw bad('staff_framing');
  const len=h['content-length'];
  if(read){if(len!==undefined&&len!=='0')throw bad('staff_body');return;}
  if(typeof len!=='string'||!/^[1-9][0-9]{0,8}$/.test(len))throw bad('staff_body');
  if(Number(len)>PLATFORM_STAFF_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(typeof h['content-type']!=='string'||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type']))
    throw bad('staff_content_type');
}
const ws='[ \\t\\r\\n]*';
const field=(key:string,value:string)=>'"'+key+'"'+ws+':'+ws+'"'+value+'"';
const phone=field('phone','[+0-9() .-]{7,30}');
const role=field('role','(?:accountant|analyst|advertiser)');
const invite=new RegExp('^'+ws+'\\{'+ws+'(?:'+phone+ws+','+ws+role+'|'+role+ws+','+ws+phone+')'+ws+'\\}'+ws+'$');
const empty=new RegExp('^'+ws+'\\{'+ws+'\\}'+ws+'$');
export function checkPlatformStaffBody(route:StaffRoute,raw:string):void{
  if(Buffer.byteLength(raw,'utf8')>PLATFORM_STAFF_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(route==='read'||route==='directory'){if(raw!=='')throw bad('staff_body');return;}
  // Exact literal keys and ASCII values prevent duplicate/escaped names,
  // unexpected nested structures and JSON.parse last-key-wins ambiguity.
  if(!(route==='invite'?invite:empty).test(raw))throw bad('staff_command_body','Проверьте поля формы');
}
);
const reportShape=new RegExp('^'+root+'/[^/]+/report/[^/]+
/** Only this module's endpoints, including its legacy optional trailing slash.
 * Other modules under the same prefix (e.g. observed-ltv) remain independent. */
export function platformStaffRoute(pathname:string):StaffRoute|null{
  const path=pathname.endsWith('/')?pathname.slice(0,-1):pathname;
  if(path===root||path===root+'/manage/summary'||report.test(path)||history.test(path))return 'read';
  if(path===root+'/manage')return 'directory';
  if(path===root+'/invite')return 'invite';
  const m=action.exec(path);return m?m[1] as 'accept'|'end':null;
}
type Request=Pick<IncomingMessage,'method'|'url'|'headers'|'rawHeaders'>;
export function checkPlatformStaffIngress(req:Request,url:URL,route:StaffRoute):void{
  const read=route==='read'||route==='directory';
  if(req.method!==(read?'GET':'POST'))throw bad('staff_method');
  if(url.pathname.endsWith('/')||req.url!==url.pathname+url.search||
    (route!=='directory'&&url.search)||Buffer.byteLength(req.url??'','utf8')>2048)
    throw bad('staff_request_target');
  const counts=new Map<string,number>();
  for(let i=0;i<req.rawHeaders.length;i+=2){
    const n=req.rawHeaders[i].toLowerCase();counts.set(n,(counts.get(n)??0)+1);
  }
  for(const name of ['authorization','content-length','content-type','transfer-encoding','content-encoding'])
    if((counts.get(name)??0)>1)throw bad('staff_headers');
  const h=req.headers;
  if(h['transfer-encoding']!==undefined||h['content-encoding']!==undefined)throw bad('staff_framing');
  const len=h['content-length'];
  if(read){if(len!==undefined&&len!=='0')throw bad('staff_body');return;}
  if(typeof len!=='string'||!/^[1-9][0-9]{0,8}$/.test(len))throw bad('staff_body');
  if(Number(len)>PLATFORM_STAFF_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(typeof h['content-type']!=='string'||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type']))
    throw bad('staff_content_type');
}
const ws='[ \\t\\r\\n]*';
const field=(key:string,value:string)=>'"'+key+'"'+ws+':'+ws+'"'+value+'"';
const phone=field('phone','[+0-9() .-]{7,30}');
const role=field('role','(?:accountant|analyst|advertiser)');
const invite=new RegExp('^'+ws+'\\{'+ws+'(?:'+phone+ws+','+ws+role+'|'+role+ws+','+ws+phone+')'+ws+'\\}'+ws+'$');
const empty=new RegExp('^'+ws+'\\{'+ws+'\\}'+ws+'$');
export function checkPlatformStaffBody(route:StaffRoute,raw:string):void{
  if(Buffer.byteLength(raw,'utf8')>PLATFORM_STAFF_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(route==='read'||route==='directory'){if(raw!=='')throw bad('staff_body');return;}
  // Exact literal keys and ASCII values prevent duplicate/escaped names,
  // unexpected nested structures and JSON.parse last-key-wins ambiguity.
  if(!(route==='invite'?invite:empty).test(raw))throw bad('staff_command_body','Проверьте поля формы');
}
);
const historyShape=new RegExp('^'+root+'/manage/[^/]+/history
/** Only this module's endpoints, including its legacy optional trailing slash.
 * Other modules under the same prefix (e.g. observed-ltv) remain independent. */
export function platformStaffRoute(pathname:string):StaffRoute|null{
  const path=pathname.endsWith('/')?pathname.slice(0,-1):pathname;
  if(path===root||path===root+'/manage/summary'||report.test(path)||history.test(path))return 'read';
  if(path===root+'/manage')return 'directory';
  if(path===root+'/invite')return 'invite';
  const m=action.exec(path);return m?m[1] as 'accept'|'end':null;
}
type Request=Pick<IncomingMessage,'method'|'url'|'headers'|'rawHeaders'>;
export function checkPlatformStaffIngress(req:Request,url:URL,route:StaffRoute):void{
  const read=route==='read'||route==='directory';
  if(req.method!==(read?'GET':'POST'))throw bad('staff_method');
  if(url.pathname.endsWith('/')||req.url!==url.pathname+url.search||
    (route!=='directory'&&url.search)||Buffer.byteLength(req.url??'','utf8')>2048)
    throw bad('staff_request_target');
  const counts=new Map<string,number>();
  for(let i=0;i<req.rawHeaders.length;i+=2){
    const n=req.rawHeaders[i].toLowerCase();counts.set(n,(counts.get(n)??0)+1);
  }
  for(const name of ['authorization','content-length','content-type','transfer-encoding','content-encoding'])
    if((counts.get(name)??0)>1)throw bad('staff_headers');
  const h=req.headers;
  if(h['transfer-encoding']!==undefined||h['content-encoding']!==undefined)throw bad('staff_framing');
  const len=h['content-length'];
  if(read){if(len!==undefined&&len!=='0')throw bad('staff_body');return;}
  if(typeof len!=='string'||!/^[1-9][0-9]{0,8}$/.test(len))throw bad('staff_body');
  if(Number(len)>PLATFORM_STAFF_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(typeof h['content-type']!=='string'||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type']))
    throw bad('staff_content_type');
}
const ws='[ \\t\\r\\n]*';
const field=(key:string,value:string)=>'"'+key+'"'+ws+':'+ws+'"'+value+'"';
const phone=field('phone','[+0-9() .-]{7,30}');
const role=field('role','(?:accountant|analyst|advertiser)');
const invite=new RegExp('^'+ws+'\\{'+ws+'(?:'+phone+ws+','+ws+role+'|'+role+ws+','+ws+phone+')'+ws+'\\}'+ws+'$');
const empty=new RegExp('^'+ws+'\\{'+ws+'\\}'+ws+'$');
export function checkPlatformStaffBody(route:StaffRoute,raw:string):void{
  if(Buffer.byteLength(raw,'utf8')>PLATFORM_STAFF_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(route==='read'||route==='directory'){if(raw!=='')throw bad('staff_body');return;}
  // Exact literal keys and ASCII values prevent duplicate/escaped names,
  // unexpected nested structures and JSON.parse last-key-wins ambiguity.
  if(!(route==='invite'?invite:empty).test(raw))throw bad('staff_command_body','Проверьте поля формы');
}
);
/** Only this module's endpoints, including its legacy optional trailing slash.
 * Other modules under the same prefix (e.g. observed-ltv) remain independent. */
export function platformStaffRoute(pathname:string):StaffRoute|null{
  const path=pathname.endsWith('/')?pathname.slice(0,-1):pathname;
  if(path===root||path===root+'/manage/summary'||report.test(path)||history.test(path))return 'read';
  if(path===root+'/manage')return 'directory';
  if(path===root+'/invite')return 'invite';
  const m=action.exec(path);return m?m[1] as 'accept'|'end':null;
}
type Request=Pick<IncomingMessage,'method'|'url'|'headers'|'rawHeaders'>;
export function checkPlatformStaffIngress(req:Request,url:URL,route:StaffRoute):void{
  const read=route==='read'||route==='directory';
  if(req.method!==(read?'GET':'POST'))throw bad('staff_method');
  if(url.pathname.endsWith('/')||req.url!==url.pathname+url.search||
    (route!=='directory'&&url.search)||Buffer.byteLength(req.url??'','utf8')>2048)
    throw bad('staff_request_target');
  const counts=new Map<string,number>();
  for(let i=0;i<req.rawHeaders.length;i+=2){
    const n=req.rawHeaders[i].toLowerCase();counts.set(n,(counts.get(n)??0)+1);
  }
  for(const name of ['authorization','content-length','content-type','transfer-encoding','content-encoding'])
    if((counts.get(name)??0)>1)throw bad('staff_headers');
  const h=req.headers;
  if(h['transfer-encoding']!==undefined||h['content-encoding']!==undefined)throw bad('staff_framing');
  const len=h['content-length'];
  if(read){if(len!==undefined&&len!=='0')throw bad('staff_body');return;}
  if(typeof len!=='string'||!/^[1-9][0-9]{0,8}$/.test(len))throw bad('staff_body');
  if(Number(len)>PLATFORM_STAFF_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(typeof h['content-type']!=='string'||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type']))
    throw bad('staff_content_type');
}
const ws='[ \\t\\r\\n]*';
const field=(key:string,value:string)=>'"'+key+'"'+ws+':'+ws+'"'+value+'"';
const phone=field('phone','[+0-9() .-]{7,30}');
const role=field('role','(?:accountant|analyst|advertiser)');
const invite=new RegExp('^'+ws+'\\{'+ws+'(?:'+phone+ws+','+ws+role+'|'+role+ws+','+ws+phone+')'+ws+'\\}'+ws+'$');
const empty=new RegExp('^'+ws+'\\{'+ws+'\\}'+ws+'$');
export function checkPlatformStaffBody(route:StaffRoute,raw:string):void{
  if(Buffer.byteLength(raw,'utf8')>PLATFORM_STAFF_BODY_LIMIT)throw new HttpError(413,'too_large');
  if(route==='read'||route==='directory'){if(raw!=='')throw bad('staff_body');return;}
  // Exact literal keys and ASCII values prevent duplicate/escaped names,
  // unexpected nested structures and JSON.parse last-key-wins ambiguity.
  if(!(route==='invite'?invite:empty).test(raw))throw bad('staff_command_body','Проверьте поля формы');
}
