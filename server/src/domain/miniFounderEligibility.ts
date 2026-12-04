// Eligibility only: this does not issue a subscription, bypass phone proof,
// grant staff roles, or authorize diagnostic commands. Keep numbers in VPS env.
export type MiniFounderSlot=1|2|3;
export type MiniFounderDecision={kind:'RESERVED_FOUNDER';slot:MiniFounderSlot;plan:'PROFESSIONAL';term:'LIFETIME'}|{kind:'SUBSCRIPTION_REQUIRED'};
const phone=/^\+79[0-9]{9}$/;
export function parseMiniFounderPhones(raw:string|undefined):readonly string[]{
  if(!raw?.trim())return Object.freeze([]);
  const values=raw.split(',').map(p=>p.trim());
  // Entire configuration is invalid if any slot is absent, malformed or duplicated.
  if(values.length!==3||values.some(p=>!phone.test(p))||new Set(values).size!==3)
    throw Error('MINI_FOUNDER_PHONES must contain exactly three distinct canonical Russian mobile numbers');
  return Object.freeze(values);
}
export function miniFounderEligibility(input:{
  configured:readonly string[];
  verifiedPhone:string|null;
  activeAccount:boolean;
  sandbox:boolean;
}):MiniFounderDecision{
  const deny={kind:'SUBSCRIPTION_REQUIRED'} as const;
  if(input.sandbox||!input.activeAccount||!input.verifiedPhone||!phone.test(input.verifiedPhone))return deny;
  if(input.configured.length!==3||input.configured.some(p=>!phone.test(p))||new Set(input.configured).size!==3)return deny;
  const slot=input.configured.indexOf(input.verifiedPhone)+1;
  if(slot<1||slot>3)return deny;
  return {kind:'RESERVED_FOUNDER',slot:slot as MiniFounderSlot,plan:'PROFESSIONAL',term:'LIFETIME'};
}
