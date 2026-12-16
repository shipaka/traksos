// An explicit local hit always wins; the model has no authority over live data or navigation.
export type TrakBotAiLane = 'local' | 'grounded' | 'neutral' | 'clarify';
export const TRAKBOT_AI_LIMIT_24H = 5;
const critical=/\b(?:abs|ebs|ecas)\b|тормоз|рулев|подвес|brak|steer/i;
const privateOrLive=/статус|налич|заказ|заявк|оплат|банк|сч[её]т|сумм|возврат|цен[ауые]|стоит|склад|остат|где курьер|парол|профил|аккаунт|адрес|телефон|документ|госномер|личны|https?:|@|\[vin|vin\b/i;
const explain=/объясни|простыми словами|попроще|переведи|подробнее/i;
const hints=['датчик','фильтр','розетка','маркировка','коробка','двигатель','температура','разъем','разъём','запчасть','деталь','параметр','схема'] as const;
export type TrakBotAiRoutingSignals={
  enabled:boolean; consent:boolean; hasLocalGuide:boolean; hasLocalReply:boolean; hasDtc:boolean;
  exactGroundedDtc:boolean; unsupportedDtc:boolean; neutral:boolean;
};
export function safetyRelevantTrakBotPrompt(message:string, ecu?:string):boolean {
  return critical.test(message+' '+(ecu??''));
}
export function localSafetyTrakBotReply():string {
  return 'Если тормоза, рулевое или подвеска работают неправильно, не продолжайте движение до проверки специалистом. Что именно произошло?';
}
export function safeTrakBotHints(message:string):string[] {
  return hints.filter(h=>message.toLowerCase().includes(h));
}
export function decideTrakBotAiLane(message:string, signals:TrakBotAiRoutingSignals):TrakBotAiLane {
  if(!signals.enabled||!signals.consent||signals.hasLocalGuide||signals.unsupportedDtc||
    safetyRelevantTrakBotPrompt(message)||privateOrLive.test(message))return 'local';
  if(signals.hasDtc)return signals.exactGroundedDtc&&explain.test(message)?'grounded':'local';
  if(signals.hasLocalReply)return 'local';
  if(signals.neutral&&!/\d/.test(message))return 'neutral';
  return safeTrakBotHints(message).length?'clarify':'local';
}
const candidates={
  part:'Как называется деталь или что написано на её маркировке?',
  vehicle:'Уточните марку, модель и год машины.',
  component:'О каком блоке или узле идёт речь?',
  symptom:'Какой симптом вы заметили и когда он появляется?',
} as const;
export function decodeTrakBotClarifier(reply:string|null):string|null {
  if(reply===null||!Object.hasOwn(candidates,reply))return null;
  return candidates[reply as keyof typeof candidates];
}
