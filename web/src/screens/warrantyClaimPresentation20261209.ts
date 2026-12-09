// UI helpers for immutable warranty events; no payment or authorization logic.
export type WarrantyEvent={event:string;actorId?:string;actorRole?:string;createdAt?:string;data?:{note?:string;reason?:string;decision?:string;position?:string}};
export type WarrantyAction='evidence'|'respond'|'appeal'|'decide';
export const warrantyActions:Record<WarrantyAction,{min:number;max:number;button:string;event:string}>={
  evidence:{min:5,max:2000,button:'Добавить доказательство',event:'evidence_added'},
  respond:{min:10,max:2000,button:'Отправить ответ',event:'performer_responded'},
  appeal:{min:20,max:2000,button:'Подать апелляцию',event:'decision_appealed'},
  decide:{min:20,max:3000,button:'Зафиксировать решение',event:'decision_recorded'},
};
export function warrantyDate(value?:string|null):string{
  if(!value||!Number.isFinite(Date.parse(value)))return 'Дата не подтверждена';
  return new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+' МСК';
}
export function eventMatches(events:readonly WarrantyEvent[],actorId:string,action:WarrantyAction,note:string,choice?:string):number{
  return events.filter(e=>e.actorId===actorId&&e.event===warrantyActions[action].event&&
    (action==='appeal'?e.data?.reason:e.data?.note)===note.trim()&&
    (action!=='decide'||e.data?.decision===choice)&&(action!=='respond'||e.data?.position===choice)).length;
}
export function actorCaption(role?:string):string{
  return role==='customer'?'Сторона клиента':role==='performer'?'Исполнитель':role==='staff'?'Сотрудник площадки':'Участник претензии';
}
export function warrantyNext(status:string,staff:boolean,performer:boolean):string{
  if(status==='submitted')return staff?'Проверьте материалы и определите дальнейшее действие.':performer?'Можно пояснить свою позицию и добавить доказательства.':'Претензия ожидает проверки. При необходимости дополните доказательства.';
  if(status==='reviewing')return staff?'Сопоставьте объяснения и доказательства перед решением.':'Материалы рассматриваются. При необходимости добавьте пояснения.';
  if(status==='appealed')return staff?'Нужна повторная проверка другим сотрудником.':'Обжалование передано на повторную проверку.';
  if(status==='decision_recorded')return 'Решение зафиксировано. Исполнение решения проверяется отдельно.';
  return 'Уточните состояние претензии в рабочем разделе.';
}
