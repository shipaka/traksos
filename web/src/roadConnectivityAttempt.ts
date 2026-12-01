// Metadata in the existing encrypted pending row, not a server receipt.
// Old rows have no marker and may already have been submitted.
export type RoadAttemptState='fresh'|'uncertain';
export function validRoadAttempt(raw:unknown):raw is RoadAttemptState{
  return raw==='fresh'||raw==='uncertain';
}
export function roadAttemptState(raw:unknown):RoadAttemptState{
  return raw==='fresh'?'fresh':'uncertain';
}
export function allowsRoadAttempt(raw:unknown,automatic:boolean):boolean{
  return !automatic||raw==='fresh';
}
