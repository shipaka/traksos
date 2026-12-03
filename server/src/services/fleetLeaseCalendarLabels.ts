import type {Queryable} from '../db/index.ts';

const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
type Row={vehicle_id:string;brand:unknown;model:unknown};
const unsafe=/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
function part(v:unknown):string|null{
  if(typeof v!=='string'||unsafe.test(v))return null;
  const s=v.trim().replace(/ +/g,' ');
  return s.length>0&&s.length<=79?s:null;
}
/** Only call after canonical contract projection has authorized all requested
 * vehicle IDs. Legacy ownership is an extra restriction, not a grant. Only
 * brand/model; no plate, VIN, phone, owner or other document metadata. */
export async function readFleetLeaseCalendarLabels(q:Queryable,actorId:string,authorizedIds:readonly string[]){
  if(!uuid(actorId)||!Array.isArray(authorizedIds)||authorizedIds.length>500||!authorizedIds.every(uuid))return null;
  const ids=[...new Set(authorizedIds)].sort();
  const result=new Map<string,string|null>();
  if(!ids.length)return result;
  const rows=await q.query<Row>('select id::text as vehicle_id,brand,model from vehicles where owner_id=$1::uuid and id=any($2::uuid[]) limit 501',[actorId,ids]);
  if(!Array.isArray(rows)||rows.length!==ids.length)return null;
  const expected=new Set(ids);
  for(const row of rows){
    if(!row||!expected.delete(row.vehicle_id))return null;
    const brand=part(row.brand),model=part(row.model);
    // Bad data is not displayed. An absent model is a normal case.
    const validModel=row.model===null||row.model===''||model!==null;
    result.set(row.vehicle_id,brand&&validModel?[brand,model].filter(Boolean).join(' '):null);
  }
  return expected.size===0?result:null;
}
export function sameFleetLeaseCalendarLabels(a:ReadonlyMap<string,string|null>,b:ReadonlyMap<string,string|null>){
  return a.size===b.size&&[...a].every(([id,label])=>b.has(id)&&b.get(id)===label);
}
