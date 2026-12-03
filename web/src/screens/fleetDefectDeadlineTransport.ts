import {decodeDefectDeadlineCalendar,validDeadlineRequest,type DefectDeadlineRequest} from './fleetDefectDeadlineView.ts';

type Dependencies={
  getToken:()=>string|null;
  isCurrent:()=>boolean;
  get:(path:string)=>Promise<unknown>;
};
const same=(a:DefectDeadlineRequest,b:DefectDeadlineRequest)=>
  a.organizationId===b.organizationId&&a.audience===b.audience&&a.from===b.from&&a.to===b.to;
export function defectDeadlinePath(req:DefectDeadlineRequest){
  if(!validDeadlineRequest(req))throw Error('invalid_defect_deadline_request');
  const query=new URLSearchParams({audience:req.audience,from:req.from,to:req.to});
  return '/api/fleet/organizations/'+encodeURIComponent(req.organizationId)+'/defect-deadlines?'+query.toString();
}
// One transport per cabinet session + organization + audience + date range.
// No caching, automatic retry, custom origin or independent bearer handling.
// Host must retire isCurrent synchronously on a role/permission change.
export function createDefectDeadlineLoader(bound:DefectDeadlineRequest,deps:Dependencies){
  const scope={organizationId:bound.organizationId,audience:bound.audience,from:bound.from,to:bound.to};
  const path=defectDeadlinePath(scope),token=deps.getToken();
  let generation=0,retired=false;
  const current=()=>!retired&&!!token&&deps.getToken()===token&&deps.isCurrent();
  return {
    retire(){retired=true;generation++;},
    async load(req:DefectDeadlineRequest){
      if(!current()||!same(scope,req))throw Error('defect_deadline_scope_changed');
      const attempt=++generation;
      const assertCurrent=()=>{
        if(!current()||attempt!==generation)throw Error('defect_deadline_scope_changed');
      };
      let raw:unknown;
      try{raw=await deps.get(path);}
      catch(error){assertCurrent();throw error;}
      assertCurrent();
      const decoded=decodeDefectDeadlineCalendar(raw,scope);
      if(!decoded)throw Error('invalid_defect_deadline_calendar');
      // Preserve the wire contract for the existing panel decoder, but do
      // not pass arbitrary fields from the response into the cabinet.
      return {...decoded,timezone:'Europe/Moscow' as const,source:'canonical_defect_registry' as const,
        bookingCreated:false as const,roadworthinessAssessed:false as const};
    }
  };
}
