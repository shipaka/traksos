export type EcuReviewState='pending'|'approved'|'rejected'|'withdrawn';
export type EcuReviewTask={
  id:string;snapshot_id:string;snapshot_digest:string;author_id:string;reviewer_id:string;assigned_by:string;
  base_generation:number;qualification_ref:string;expires_at:Date|string;state:EcuReviewState;revision:number;
};
export function reviewIsCurrent(t:EcuReviewTask,now:Date):boolean{
  const until=new Date(t.expires_at).getTime(),time=now.getTime();
  return Number.isFinite(until)&&Number.isFinite(time)&&until>time&&t.author_id!==t.reviewer_id&&
    t.assigned_by!==t.reviewer_id&&Number.isSafeInteger(t.revision)&&t.revision>=1;
}
export function reviewCanDecide(t:EcuReviewTask,actorId:string,generation:number,revision:number,now:Date):boolean{
  return t.state==='pending'&&t.reviewer_id===actorId&&t.base_generation===generation&&
    t.revision===revision&&reviewIsCurrent(t,now);
}
export function reviewCanPublish(t:EcuReviewTask,actorId:string,snapshotId:string,digest:string,generation:number,now:Date):boolean{
  return t.state==='approved'&&t.revision===2&&t.snapshot_id===snapshotId&&t.snapshot_digest===digest&&
    t.base_generation===generation&&t.reviewer_id!==actorId&&reviewIsCurrent(t,now);
}
export function reviewCanServe(t:EcuReviewTask,snapshotId:string,digest:string,activeGeneration:number,now:Date):boolean{
  return t.state==='approved'&&t.revision===2&&t.snapshot_id===snapshotId&&t.snapshot_digest===digest&&
    t.base_generation+1===activeGeneration&&reviewIsCurrent(t,now);
}
