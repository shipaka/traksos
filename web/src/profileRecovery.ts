// Keep independent profile edits separate; never resend untouched stale fields.
export type ProfileFields = {name:string; company:string; inn:string};
export function profileFields(me:{name:string|null;company_name:string|null;company_inn:string|null}):ProfileFields {
  return {name:me.name??'',company:me.company_name??'',inn:me.company_inn??''};
}
export function profilePatch(before:ProfileFields, draft:ProfileFields, companyAllowed:boolean){
  return {
    ...(draft.name!==before.name?{name:draft.name}:{}),
    ...(companyAllowed&&draft.company!==before.company?{companyName:draft.company||null}:{}),
    ...(companyAllowed&&draft.inn!==before.inn?{companyInn:draft.inn||null}:{})
  };
}
export function profileConflicts(before:ProfileFields,draft:ProfileFields,latest:ProfileFields,companyAllowed:boolean){
  const keys: (keyof ProfileFields)[] = companyAllowed?['name','company','inn']:['name'];
  return keys.filter(k=>draft[k]!==before[k]&&latest[k]!==before[k]&&latest[k]!==draft[k]);
}
