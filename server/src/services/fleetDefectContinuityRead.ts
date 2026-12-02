import { z } from 'zod';
import type { Queryable } from '../db/index.ts';
import { forbidden, notFound, conflict } from '../http/router.ts';
import type { DefectSheetRevision } from '../domain/fleetDefectSheet.ts';
import { projectDefectRevisionContinuity } from '../domain/fleetDefectRevisionContinuity.ts';
import type { DefectOrganizationAuthorizer, DefectOrganizationRequest, DefectOrganizationGrant } from './fleetOrganizationDefectRead.ts';

const uuid = z.string().uuid().transform(v=>v.toLowerCase());
const rev = z.number().int().min(1).max(100);
const stamp = z.string().regex(/^[A-Za-z0-9_:-]{1,160}$/);
const boundSchema = z.object({
  actorId:uuid, organizationId:uuid, vehicleId:uuid, ownerId:uuid,
  membershipId:uuid, vehicleScopeId:uuid, sheetId:uuid,
}).strict();
type Bound = z.infer<typeof boundSchema>;
const permissionSchema = z.object({scope:boundSchema,allowed:z.literal(true),authorityStamp:stamp}).strict();
const historySchema = z.object({
  scope:boundSchema,authorityStamp:stamp,sourceStamp:stamp,headRevision:rev,
  linksComplete:z.literal(true),links:z.array(z.unknown()).max(2000),
  followups:z.array(z.object({revision:rev,complete:z.boolean(),events:z.array(z.unknown()).max(2000)}).strict()).max(100),
}).strict();
// No default implementation. The provider must prove live session, current
// and historical authority, scope epoch, canonical events/link coverage and
// independent evidence validation using the same locked transaction.
export interface DefectContinuitySource {
  authorize(q:Queryable,scope:Bound):Promise<unknown>;
  history(q:Queryable,scope:Bound,headRevision:number,
    confirmedRevisions:readonly number[]):Promise<unknown>;
}
function binding(request:DefectOrganizationRequest,g:DefectOrganizationGrant,sheetId:string):Bound {
  if(g.canReadDefectSheets!==true || g.actorId!==request.actor.id ||
    g.organizationId!==request.organizationId || g.vehicleId!==request.vehicleId) throw forbidden();
  const b=boundSchema.safeParse({actorId:g.actorId,organizationId:g.organizationId,
    vehicleId:g.vehicleId,ownerId:g.legacyOwnerId,membershipId:g.membershipId,
    vehicleScopeId:g.vehicleScopeId,sheetId});
  if(!b.success) throw forbidden();
  return b.data;
}
function same(a:Bound,b:Bound) {
  return (Object.keys(a) as (keyof Bound)[]).every(k=>a[k]===b[k]);
}
async function authorize(q:Queryable,source:DefectContinuitySource,b:Bound) {
  const p=permissionSchema.safeParse(await source.authorize(q,b));
  if(!p.success || !same(b,p.data.scope)) throw forbidden();
  return p.data;
}
type Row={revision:number;snapshot:DefectSheetRevision};
async function inventory(q:Queryable,b:Bound) {
  const rows=await q.query<Row>(
    `select r.revision,r.snapshot
      from fleet_defect_sheets s join fleet_defect_sheet_revisions r on r.sheet_id=s.id
      where s.id=$1 and s.organization_id=$2 and s.vehicle_id=$3 and s.owner_id=$4
        and r.vehicle_id=s.vehicle_id and r.owner_id=s.owner_id
      order by r.revision asc limit 101`,
    [b.sheetId,b.organizationId,b.vehicleId,b.ownerId]);
  if(!rows.length) throw notFound('Ведомость не найдена');
  if(rows.length>100) throw conflict('defect_continuity_limit');
  // Independently check full head even if a damaged row was excluded by scope.
  const head=await q.one<{head_revision:number}>(
    `select max(r.revision) as head_revision from fleet_defect_sheets s
      join fleet_defect_sheet_revisions r on r.sheet_id=s.id
      where s.id=$1 and s.organization_id=$2 and s.vehicle_id=$3 and s.owner_id=$4`,
    [b.sheetId,b.organizationId,b.vehicleId,b.ownerId]);
  if(head?.head_revision!==rows.length || rows.some((r,i)=>r.revision!==i+1 ||
    r.snapshot?.revision!==r.revision || r.snapshot.sheetId!==b.sheetId ||
    r.snapshot.ownerId!==b.ownerId || r.snapshot.vehicleId!==b.vehicleId))
    throw conflict('defect_continuity_inventory');
  return rows;
}
async function history(q:Queryable,source:DefectContinuitySource,b:Bound,authorityStamp:string,rows:Row[]) {
  const confirmed=rows.filter(r=>r.snapshot.status==='confirmed').map(r=>r.revision);
  const p=historySchema.safeParse(await source.history(q,b,rows.length,confirmed));
  if(!p.success || !same(b,p.data.scope) || p.data.authorityStamp!==authorityStamp ||
      p.data.headRevision!==rows.length) throw forbidden();
  const coverage=p.data.followups.map(f=>f.revision).sort((a,b)=>a-b);
  if(JSON.stringify(coverage)!==JSON.stringify(confirmed))
    throw conflict('defect_continuity_coverage');
  if(p.data.followups.reduce((n,f)=>n+f.events.length,0)>10000)
    throw conflict('defect_continuity_limit');
  return p.data;
}

export class FleetDefectContinuityRead {
  constructor(private readonly authorizer:DefectOrganizationAuthorizer,
    private readonly source:DefectContinuitySource,private readonly clock=()=>new Date()) {}
  async read(raw:DefectOrganizationRequest,rawSheetId:string) {
    if(raw.actor.status!=='active') throw forbidden();
    const request={...raw,actor:{...raw.actor,id:uuid.parse(raw.actor.id)},
      organizationId:uuid.parse(raw.organizationId),vehicleId:uuid.parse(raw.vehicleId)};
    const sheetId=uuid.parse(rawSheetId);
    return this.authorizer.withAccess(request,async(q,g)=>{
      const b=binding(request,g,sheetId);
      const first=await authorize(q,this.source,b);
      const rows=await inventory(q,b), inventoryDigest=JSON.stringify(rows);
      const initial=await history(q,this.source,b,first.authorityStamp,rows), sourceDigest=JSON.stringify(initial);
      const followups=new Map(initial.followups.map(f=>[f.revision,{complete:f.complete,events:f.events}]));
      const asOf=this.clock().toISOString();
      const result=projectDefectRevisionContinuity({
        access:{organizationId:b.organizationId,ownerId:b.ownerId,vehicleId:b.vehicleId,canRead:true},
        sheetId,expectedHead:rows.length,revisionsComplete:true,linksComplete:true,
        revisions:rows.map(r=>r.snapshot.status==='confirmed'
          ?{sheet:r.snapshot,followup:followups.get(r.revision)}:{sheet:r.snapshot}),
        links:initial.links,now:asOf,
      });
      const latest=await inventory(q,b);
      if(JSON.stringify(latest)!==inventoryDigest) throw conflict('defect_continuity_changed');
      const finalSource=await history(q,this.source,b,first.authorityStamp,latest);
      const last=await authorize(q,this.source,b);
      if(!same(b,binding(request,g,sheetId)) || last.authorityStamp!==first.authorityStamp ||
        JSON.stringify(finalSource)!==sourceDigest) throw conflict('defect_continuity_changed');
      return {scope:result.scope,sheetId,headRevision:result.headRevision,
        latestConfirmedRevision:result.latestConfirmedRevision,headIsDraft:result.headIsDraft,
        historyComplete:result.historyComplete,asOf,
        items:result.groups.map(group=>{
          const latestRow=group.occurrences[group.occurrences.length-1]!.row;
          return {root:group.root,latest:group.latest,component:latestRow.component,
            description:latestRow.description,status:group.status,
            historyComplete:group.historyComplete,earliestPendingDueAt:group.earliestPendingDueAt,
            omittedFromLatestConfirmed:group.omittedFromLatestConfirmed,
            occurrenceCount:group.occurrences.length};
        })};
    });
  }
}
