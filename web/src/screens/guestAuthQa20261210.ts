export function normalizeGuestSmsCode(value:string):string { return value.replace(/\D/g,'').slice(0,6); }
export function guestCustomerRoleLabel(role:'owner'|'driver'):string { return role==='driver'?'Водитель автопарка':'Владелец / автопарк'; }
