// One mounted, authenticated call overlay owns these snapshot generations.
export function createCallSnapshotSync(isCurrent:()=>boolean) {
  let active=true;
  let generation=0;
  const current=()=>active&&isCurrent();
  return {
    current,
    begin:()=>++generation,
    invalidate:()=>{generation++;},
    accepts:(ticket:number)=>current()&&ticket===generation,
    dispose:()=>{active=false;generation++;},
  };
}
