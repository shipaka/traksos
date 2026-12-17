export type BookingAction='answer'|'cancel'|'confirm';
export type BookingIntent={path:BookingAction;before:string;expected:string;okText:string;answer?:string;expectedQuestion?:string};

export function readClientBooking(value:unknown,id:string) {
  const b=value as Record<string,any>|null;
  if(!b||typeof b!=='object'||b.id!==id||typeof b.status!=='string'||
    (b.mine!==true&&(!b.center||typeof b.center.name!=='string'||
      !Array.isArray(b.notes)||!b.notes.every((n:unknown)=>!!n&&typeof n==='object'&&typeof (n as {text?:unknown}).text==='string')||
      !Array.isArray(b.works)||!b.works.every((work:unknown)=>typeof work==='string'))))
    throw new Error('Получены неполные данные записи СТО.');
  return b;
}

export function clientBookingReceipt(b:ReturnType<typeof readClientBooking>,intent:BookingIntent){
  if(intent.path==='answer'){
    if(intent.expectedQuestion!==undefined&&b.clarifyQ!==intent.expectedQuestion)return 'changed';
    if(b.status!=='clarify'&&typeof intent.answer==='string'&&b.clientAnswer===intent.answer)return 'confirmed';
  }
  if(intent.path!=='answer'&&b.status===intent.expected)return 'confirmed';
  if(b.status!==intent.before)return 'changed';
  return 'pending';
}
