export function warrantyEventFor(e:any,orderId:string,claimId?:string|null):boolean {
  return e?.type==='connection_restored'||(e?.type==='warranty'&&(e.orderId===orderId||!!claimId&&e.claimId===claimId));
}
export function normalizeHandoffCode(value:string):string{return value.replace(/[^0-9]/g,'').slice(0,6);}
export function remedyState(job:any):string {
  const states:Record<string,string>={offered:job?.clientApprovedAt?'Способ согласован · ждём исполнителя':'Предложено · ждём согласия клиента',accepted:'Исполнитель принял исправление',reported_done:'Исполнитель сообщил об исправлении · ждём подтверждения клиента',client_confirmed:'Клиент подтвердил исправление',declined:'Исполнитель отказался',client_declined:'Клиент отказался'};
  return states[job?.status]??'Состояние уточняется';
}
export function remedyClientAction(job:any,claim:any,userId:string|undefined):'approve'|'confirm'|null{
  if(!userId||job?.clientId!==userId||claim?.clientId!==userId||job?.claimId!==claim?.id||job?.sourceOrderId!==claim?.orderId||job?.clientChargeKopecks!==0||claim?.status!=='decision_recorded')return null;
  const decision=job.fundingSource==='platform'?'repair_by_alternative':job.fundingSource==='performer_in_kind'?'repair_by_original':null;
  if(!decision||claim.decision!==decision)return null;
  if(job.status==='offered'&&!job.clientApprovedAt)return 'approve';
  return job.status==='reported_done'?'confirm':null;
}
export function inspectionRecordedTime(item:any,format:(value:string)=>string):string {
  if(!['completed','rejected'].includes(item?.status))return '';
  if(typeof item.result_at==='string'&&Number.isFinite(Date.parse(item.result_at)))
    return 'Результат зафиксирован в TrakSOS: '+format(item.result_at)+'. Это не дата выдачи диагностической карты.';
  const updated=typeof item.updated_at==='string'&&Number.isFinite(Date.parse(item.updated_at))
    ?' Последнее обновление записи: '+format(item.updated_at)+'.':'';
  return 'Дата фиксации результата не подтверждена отдельным событием.'+updated+' Это не дата выдачи диагностической карты.';
}
