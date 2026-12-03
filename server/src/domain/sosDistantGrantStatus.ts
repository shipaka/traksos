export const distantGrantStates=['pending','published','accepted_intent','declined_intent',
  'withdrawn','revoked','superseded','expired','closed'] as const;
export type DistantGrantState=typeof distantGrantStates[number];

export interface DistantGrantFacts {
  withdrawn:boolean;
  revoked:boolean;
  superseded:boolean;
  currentSearch:boolean;
  expired:boolean;
  published:boolean;
  customerDecision:'accept'|'decline'|null;
  anotherAccepted:boolean;
}
export function distantGrantStatus(f:DistantGrantFacts):DistantGrantState {
  // Current usability and historical decision are independent. In particular
  // a withdrawal never erases a prior customer decision.
  if(f.withdrawn)return 'withdrawn';
  if(f.revoked)return 'revoked';
  if(f.superseded)return 'superseded';
  if(!f.currentSearch||f.anotherAccepted)return 'closed';
  if(f.published&&f.customerDecision==='accept')return 'accepted_intent';
  if(f.published&&f.customerDecision==='decline')return 'declined_intent';
  if(f.expired)return 'expired';
  return f.published?'published':'pending';
}
