import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {normalizeCatalog,type CatalogBrandInput,type CatalogSnapshotInput,type VehicleCategory} from '../domain/vehicleReference.ts';

// Immutable historical candidate, not an active source. Rights approval and
// publication remain separate administrator operations in VehicleReferenceService.
const pin='e200ca39539bccbecd609084c98e2bf1afa1fab6';
const categories=['passenger','truck','van','bus'] as const;
type Category=typeof categories[number];
const category=(v:unknown):v is Category=>typeof v==='string'&&(categories as readonly string[]).includes(v);
const text=(v:unknown):v is string=>typeof v==='string'&&v.length>0;
const key=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{1,63}$/.test(v);
const scoped=(c:VehicleCategory,k:string)=>c+':'+k;

export function convertPinnedVehiclesDb(raw:Buffer):CatalogSnapshotInput {
  const blob=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
  if(blob!==pin)throw Error('VehiclesDB candidate blob differs from reviewed archive');
  const data=JSON.parse(raw.toString('utf8'));
  if(data.dataset!=='VehiclesDB'||data.sourceVersion!=='2026.11.11'||
    data.sourceBlobSha!=='c83f03e1c56384d8ff58fd8667635ecac88bc2c5'||
    data.license!=='CC-BY-4.0'||data.licenseUrl!=='https://creativecommons.org/licenses/by/4.0/'||
    !Array.isArray(data.makes)||!Array.isArray(data.models)||
    data.makes.length!==499||data.models.length!==8460)throw Error('VehiclesDB metadata mismatch');
  const brands=new Map<string,CatalogBrandInput>(),makeIds=new Set<string>();
  for(const row of data.makes){
    if(!Array.isArray(row)||row.length!==3||!key(row[0])||!text(row[1])||
      !Array.isArray(row[2])||row[2].length===0||makeIds.has(row[0]))throw Error('Invalid VehiclesDB make');
    makeIds.add(row[0]);
    for(const c of row[2]){
      if(!category(c)||brands.has(scoped(c,row[0])))throw Error('Invalid VehiclesDB make category');
      brands.set(scoped(c,row[0]),{category:c,key:row[0],name:row[1],models:[]});
    }
  }
  for(const row of data.models){
    if(!Array.isArray(row)||row.length!==4||!category(row[0])||!key(row[1])||!key(row[2])||!text(row[3]))
      throw Error('Invalid VehiclesDB model');
    const brand=brands.get(scoped(row[0],row[1]));
    if(!brand)throw Error('VehiclesDB model without matching make/category');
    // Registration observations are NOT production years or VIN applicability.
    brand.models.push({key:row[2],name:row[3],yearFrom:null,yearTo:null});
  }
  const empty=[...brands].filter(([,b])=>b.models.length===0).map(([k])=>k).sort();
  if(JSON.stringify(empty)!==JSON.stringify(['passenger:hiphi','passenger:skyworth']))
    throw Error('Unexpected empty make categories');
  const canonical=normalizeCatalog({sourceRevision:'2026.11.11',brands:[...brands.values()].filter(b=>b.models.length>0)});
  if(canonical.modelCount!==8460||canonical.brandCount!==659)throw Error('VehiclesDB candidate count mismatch');
  return {sourceRevision:canonical.sourceRevision,brands:canonical.brands};
}
export async function readPinnedVehiclesDbCandidate(){
  const raw=await readFile(new URL('../../data/vehiclesdb_2026_11_11.json',import.meta.url));
  return convertPinnedVehiclesDb(raw);
}
