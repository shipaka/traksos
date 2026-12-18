/** Explicit UTC+03 calendar boundaries, independent of PostgreSQL session timezone. */
export function agentMonthBounds(period:string):{from:string;to:string}|null{
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))return null;
  const [year,month]=period.split('-').map(Number);
  if(year<1||year>=9999)return null;
  const next=month===12?`${String(year+1).padStart(4,'0')}-01`:`${String(year).padStart(4,'0')}-${String(month+1).padStart(2,'0')}`;
  return {from:period+'-01T00:00:00+03:00',to:next+'-01T00:00:00+03:00'};
}
