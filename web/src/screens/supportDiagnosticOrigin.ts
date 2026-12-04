import type {SupportDiagnosticDraft} from './supportDiagnosticDraft.ts';
export type DiagnosticOrigin=SupportDiagnosticDraft['screen'];
const origins:readonly DiagnosticOrigin[]=['client_home','orders','order_detail','garage','fleet',
  'master_workspace','service_workspace','tow_workspace','insurance','parts','finance',
  'support','admin_workspace','moderation','other'];

/** Classify only known logical route prefixes; never return a dynamic segment. */
export function classifyDiagnosticOrigin(route:readonly string[],mode:string,performerKind?:unknown,roles:readonly string[]=[]):DiagnosticOrigin{
  const [a,b,c]=route;
  // Registration grants a cabinet role before the optional performer profile is filled.
  // Only an unambiguous authenticated tow role can supply the missing kind.
  const tow=performerKind==='tow'||(performerKind==null&&roles.includes('tow')&&!roles.includes('master'));
  switch(a){
    case 'order':return 'order_detail';
    case 'orders':case 'sos':case 'new':return 'orders';
    case 'garage':return 'garage';
    case 'fleet':return 'fleet';
    case 'shop':return 'parts';
    case 'work':return b==='me'&&c==='money'?'finance':tow?'tow_workspace':'master_workspace';
    case 'base':return b==='money'?'finance':'service_workspace';
    case 'services':case 'booking':return 'service_workspace';
    case 'insurance':return 'insurance';
    case 'admin':return 'admin_workspace';
    case 'moderation':return 'moderation';
    case 'support':return 'support';
    default:return !a&&mode==='client'?'client_home':'other';
  }
}

/** Only one exact known label, never an arbitrary route, identifier or query. */
export function readDiagnosticOrigin(hash:string):DiagnosticOrigin|null{
  const [path,query,...rest]=hash.split('?');
  if(rest.length||!/^#\/support\/(new|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.test(path)||!query)return null;
  const params=new URLSearchParams(query);
  const entries=[...params.entries()];
  if(entries.length!==1||entries[0][0]!=='diagnosticOrigin')return null;
  const value=entries[0][1];
  return origins.includes(value as DiagnosticOrigin)?value as DiagnosticOrigin:null;
}
export function diagnosticOriginQuery(origin:DiagnosticOrigin|null):string{
  return origin&&origins.includes(origin)?'?diagnosticOrigin='+origin:'';
}
