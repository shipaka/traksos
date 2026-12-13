export type ArchiveKind = 'all'|'order'|'booking';
export type ArchiveStatus = 'all'|'finished'|'cancelled'|'no_performer';
export type ArchiveFilters = {query:string;kind:ArchiveKind;status:ArchiveStatus};
export const noArchiveFilters:ArchiveFilters = {query:'',kind:'all',status:'all'};

const searchKey=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
export function archiveStepMatches(row:any,kind:Exclude<ArchiveKind,'all'>,filters:ArchiveFilters){
  if(filters.kind!=='all'&&filters.kind!==kind)return false;
  const status=row.status===(kind==='order'?'completed':'closed')?'finished':row.status;
  if(filters.status!=='all'&&filters.status!==status)return false;
  const query=searchKey(filters.query.trim());
  if(!query)return true;
  const number=query.match(/^(?:№|no\.?)?\s*(\d+)$/u);
  if(number)return row.number!=null&&String(row.number)===number[1];
  const vehicle=kind==='order'?[row.v_brand??row.brand,row.v_model]:[row.vehicle?.brand,row.vehicle?.model];
  const words=searchKey(vehicle.filter(v=>typeof v==='string').join(' '));
  return query.split(/\s+/u).every(word=>words.includes(word));
}
