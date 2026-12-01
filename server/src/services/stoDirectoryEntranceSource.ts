import { createHash } from 'node:crypto';
import type { Queryable } from '../db/index.ts';
import { bad, conflict } from '../http/router.ts';
import { normalizeEntrancePoint, sameEntrancePoint, type EntranceDecision } from '../domain/stoEntranceCorrection.ts';

export const isDirectoryEntranceId=(v:unknown):v is string=>
  typeof v==='string'&&v.length<=120&&/^directory:[a-z0-9-]+$/.test(v);
export type DirectoryEntranceSnapshot={
  id:string;name:string;address:string;lat:number|null;lng:number|null;
  state:string;revision:number;source_reuse_checked:boolean;location_checked:boolean;
};
export function directoryEntranceVisible(c:DirectoryEntranceSnapshot):boolean {
  return isDirectoryEntranceId(c.id)&&c.state==='published'&&c.source_reuse_checked===true&&
    c.location_checked===true&&Number.isSafeInteger(c.revision)&&c.revision>0&&
    !!normalizeEntrancePoint({lat:c.lat,lng:c.lng})&&Math.abs(c.lat!)<=85;
}
export function directoryEntranceFingerprint(c:DirectoryEntranceSnapshot):string {
  // Unlike the legacy partner snapshot, the canonical directory revision also
  // catches ABA edits and review/visibility changes.
  return createHash('sha256').update(JSON.stringify(['directory',c.id,c.revision,c.name,c.address,c.lat,c.lng,
    c.state,c.source_reuse_checked,c.location_checked])).digest('hex');
}
export async function lockDirectoryEntrance(q:Queryable,id:string):Promise<DirectoryEntranceSnapshot|null> {
  if(!isDirectoryEntranceId(id))return null;
  return (await q.one<DirectoryEntranceSnapshot>(
    'select id,name,address,lat,lng,state,revision,source_reuse_checked,location_checked from sto_directory_sites where id=$1 for update',
    [id]))??null;
}
export async function applyDirectoryEntrance(q:Queryable,c:DirectoryEntranceSnapshot,
  decision:Extract<EntranceDecision,{decision:'approve'}>,actorId:string):Promise<void>{
  if(!directoryEntranceVisible(c))throw conflict('entrance_stale','Карточка уже изменилась');
  if(Math.abs(decision.point.lat)>85||!normalizeEntrancePoint(decision.point))
    throw bad('entrance_point','Координаты вне диапазона карты');
  if(sameEntrancePoint(decision.point,normalizeEntrancePoint({lat:c.lat,lng:c.lng})))
    throw bad('entrance_no_change','Новая точка совпадает с текущей');
  // Do not change state, source rights, category, phone or affiliation.
  // Previous geocode evidence is no longer evidence for the corrected point.
  const row=await q.one<{id:string}>(
    "update sto_directory_sites set lat=$3,lng=$4,reviewed_by=$5,reviewed_at=now(),updated_at=now(),revision=revision+1,"+
    "geocode_source=null,geocode_accuracy=null,geocode_matched_address=null,geocoded_at=null "+
    "where id=$1 and revision=$2 and state='published' and source_reuse_checked and location_checked returning id",
    [c.id,c.revision,decision.point.lat,decision.point.lng,actorId]);
  if(!row||row.id!==c.id)throw conflict('entrance_stale','Карточка уже изменилась');
}
