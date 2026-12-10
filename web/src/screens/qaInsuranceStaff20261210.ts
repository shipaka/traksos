// #432 QA24H-17: presentation and explicit rejection classification only.
export function staffInvitationPhoneValid(raw:string):boolean{
  const value=raw.trim();
  if(value.length>30||!/^[+\d\s().-]+$/.test(value))return false;
  const digits=value.replace(/\D/g,'');
  return digits.length===10||digits.length===11;
}
export function knownStaffInvitationRefusal(status:number,code:string):boolean{
  // Only documented pre-write failures, never arbitrary HTTP or transport errors.
  return (status===400&&['validation','invitation_unavailable','invalid_staff_invitation'].includes(code))
    ||(status===409&&code==='staff_assignment_exists');
}
