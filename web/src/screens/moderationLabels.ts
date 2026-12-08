const DECISIONS:Record<string,Record<string,string>>={
  dispute:{client:'В пользу клиента',performer:'В пользу исполнителя',partial:'Частично',agreed:'Стороны договорились'},
  appeal:{upheld:'Обжалование принято — ограничение снято',rejected:'Ограничение остаётся'},
  review:{hide:'Отзыв скрыт',keep:'Отзыв остаётся'}
};
export const moderationDecisionLabel=(kind:string,decision:string|null|undefined)=>!decision?'ожидается':DECISIONS[kind]?.[decision]??Object.values(DECISIONS).map(group=>group[decision]).find(Boolean)??'Уточняется';
export const moderationStatusLabel=(status:string)=>status==='open'?'На рассмотрении':status==='resolved'?'Решено':'Уточняется';
