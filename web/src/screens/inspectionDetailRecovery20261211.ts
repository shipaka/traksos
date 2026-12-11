// Mirrors the existing inspection PATCH consent audiences; never grants permission.
export function inspectionTermsAccepted(value:unknown,audience:'inspection'|'insurer'):boolean {
  if(!Array.isArray(value))return false;
  return [audience,'privacy'].every(required=>{
    const rows=value.filter(row=>row&&typeof row==='object'&&row.audience===required);
    if(rows.length!==1)return false;
    const row=rows[0];
    return row.accepted===true&&(row.current===null||
      (row.current&&typeof row.current.id==='string'&&row.current.id.length>0&&row.current.audience===required));
  });
}
