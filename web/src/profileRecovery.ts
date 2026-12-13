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

// A partial read is not a fresh baseline and cannot authorize a write.
export function readProfileFields(value:unknown,id:string,companyAllowed:boolean):ProfileFields|null {
  if(!value||typeof value!=='object')return null;
  const row=value as Record<string,unknown>;
  const text=(x:unknown):x is string|null=>typeof x==='string'||x===null;
  if(row.id!==id||!text(row.name))return null;
  if(companyAllowed&&(!text(row.company_name)||!text(row.company_inn)))return null;
  return profileFields({name:row.name,company_name:text(row.company_name)?row.company_name:null,company_inn:text(row.company_inn)?row.company_inn:null});
}

export function remainingProfileDraft(before:ProfileFields,draft:ProfileFields,current:ProfileFields,companyAllowed:boolean):ProfileFields {
  return {
    name:draft.name===before.name?current.name:draft.name,
    company:!companyAllowed||draft.company===before.company?current.company:draft.company,
    inn:!companyAllowed||draft.inn===before.inn?current.inn:draft.inn
  };
}
