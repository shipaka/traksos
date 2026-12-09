// Keep explicit vehicle scope distinct from an unfiltered history.
export function miniFilterState(filter:string,vehicles:readonly {id:string}[],trailers:readonly {id:string}[],garageConfirmed:boolean):'all'|'confirmed'|'unavailable'|'checking' {
  if(!filter)return 'all';
  if(!garageConfirmed)return 'checking';
  return (filter.startsWith('trailer-')?trailers.some(t=>'trailer-'+t.id===filter):vehicles.some(v=>v.id===filter))?'confirmed':'unavailable';
}
export function mergeMiniPage<T extends {id:string}>(previous:readonly T[],incoming:readonly T[],append:boolean):T[]{
  const rows=append?[...previous]:[];
  const seen=new Set(rows.map(r=>r.id));
  for(const row of incoming)if(!seen.has(row.id)){seen.add(row.id);rows.push(row);}
  return rows;
}
export function miniHistoryStatus(loading:boolean,error:string,loaded:boolean,count:number):'loading'|'error'|'empty'|'ready'|'idle' {
  return loading?'loading':error?'error':!loaded?'idle':count===0?'empty':'ready';
}
