import type {TechnicalRequest} from './fleetTechnicalWorkspaceView.ts';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const keys=['workspace','tasks','history','replacements','plan','reminders','calendar'] as const;
export type CabinetCapability={actorId:string;organizationId:string;membershipId:string;audience:'owner'|'mechanic';features:Record<typeof keys[number],boolean>};
export function decodeCabinetCapability(raw:unknown,actorId:string):CabinetCapability|null{
  if(!obj(raw)||raw.enabled!==true||raw.actorId!==actorId||!uuid(actorId)||!uuid(raw.organizationId)||!uuid(raw.membershipId)||
    (raw.audience!=='owner'&&raw.audience!=='mechanic')||!obj(raw.features))return null;
  const f=raw.features;
  if(Object.keys(f).length!==keys.length||keys.some(k=>typeof f[k]!=='boolean')||
    (raw.audience==='mechanic'&&(f.history||f.replacements||f.plan||f.calendar)))return null;
  return {actorId,organizationId:raw.organizationId,membershipId:raw.membershipId,audience:raw.audience,
    features:Object.fromEntries(keys.map(k=>[k,f[k]])) as CabinetCapability['features']};
}
export function technicalWorkspacePath(req:TechnicalRequest){
  if(!uuid(req.organizationId)||(req.audience!=='owner'&&req.audience!=='mechanic')||
    (req.audience==='mechanic'&&req.period!==null))throw Error('invalid_workspace_scope');
  const q=new URLSearchParams({audience:req.audience});
  if(req.period){q.set('fromMs',String(req.period.fromMs));q.set('toMs',String(req.period.toMs));}
  return '/api/fleet/organizations/'+req.organizationId+'/technical-workspace?'+q;
}
