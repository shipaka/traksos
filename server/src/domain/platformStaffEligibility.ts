// One account eligibility policy, independent of employment assignment and session.
export type StaffAccount={
  id:string;phone:string;name:string|null;roles:string[];status:string;owner_id:string|null;
  deleted_at:Date|null;delete_requested_at:Date|null;admin_preview_until:Date|null;
};
export type StaffEligibilityConfig={
  adminPhones:readonly string[];moderatorPhones:readonly string[];
  insurerPrimaryPhone:string;recoveryContactPhone:string;
};
const personalRoles=['client','driver'];
export function excludedStaffPhones(c:StaffEligibilityConfig):string[]{
  return [...new Set([...c.adminPhones,...c.moderatorPhones,c.insurerPrimaryPhone,c.recoveryContactPhone])];
}
export function activeStaffAccount(a:StaffAccount|undefined):a is StaffAccount{
  return !!a&&a.status==='active'&&!a.owner_id&&!a.deleted_at&&!a.delete_requested_at&&!a.admin_preview_until;
}
export function eligibleStaffEmployee(a:StaffAccount|undefined,c:StaffEligibilityConfig):a is StaffAccount{
  return activeStaffAccount(a)&&a.roles.length===1&&personalRoles.includes(a.roles[0])&&!excludedStaffPhones(c).includes(a.phone);
}
/** Fixed users alias u; parameter positions originate only in the caller's
 * static SQL. Identical account predicates to eligibleStaffEmployee above.
 * COALESCE makes missing/NULL rows in an aggregate fail closed. */
export function staffEligibilitySql(excludedParam:6|2,rolesParam:7|3):string{
  return `coalesce((u.id is not null and u.status='active' and u.owner_id is null
    and u.deleted_at is null and u.delete_requested_at is null and u.admin_preview_until is null
    and cardinality(u.roles)=1 and u.roles[1]=any($${rolesParam}::text[])
    and not (u.phone=any($${excludedParam}::text[]))),false)`;
}
export function staffEligibilityParams(c:StaffEligibilityConfig){return [excludedStaffPhones(c),[...personalRoles]];}
