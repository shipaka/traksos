import type {Db} from '../db/index.ts';
import type {DefectGrantNotify} from '../http/fleetDefectDeadlineGrantManagement.ts';
type Live={live(ids:string[],event:Record<string,unknown>):void};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
// Resolve the immutable committed grant, including revoked/retired grants.
// A current-active membership filter would miss the person whose access ended.
// No broadcast, no defect data, grant IDs, vehicle IDs or user IDs in event.
export function createDefectGrantNotifier(db:Db,notifier:Live):DefectGrantNotify{
  return async change=>{
    if(db.driver!=='pg'||!uuid(change.organizationId)||!uuid(change.grantId)||!uuid(change.ownerId))throw Error('invalid_defect_grant_notification');
    const g=await db.one<{id:string;organization_id:string;owner_id:string;actor_id:string}>(`
      select id,organization_id,owner_id,actor_id from fleet_defect_read_grants
      where id=$1 and organization_id=$2 and owner_id=$3`,[change.grantId,change.organizationId,change.ownerId]);
    if(!g||g.id!==change.grantId||g.organization_id!==change.organizationId||g.owner_id!==change.ownerId||!uuid(g.actor_id))
      throw Error('defect_grant_notification_unavailable');
    notifier.live([...new Set([g.owner_id,g.actor_id])],{type:'fleet_staff'});
  };
}
