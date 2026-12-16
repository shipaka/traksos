import {TrakBotGuideMascot} from './trakbotGuideMascot.tsx';
import './trakbotMascot.css';
/**
 * TrackSalesBot/TrakBot character: ONE canonical truck technician across desktop,
 * Android WebView, the guest dock and the private chat.
 * Actual approved images: variant #3 30-frame WebP spritesheet committed in web/public.
 * All reactions are decorative render states, never sent as chat messages or billing events.
 */
export const BOT_REACTIONS = [
  { id: 'hello', label: 'Привет!', mark: '✦', face: 'smile' },
  { id: 'typing', label: 'Печатаю', mark: '···', face: 'focus' },
  { id: 'thinking', label: 'Думаю', mark: '?', face: 'focus' },
  { id: 'idea', label: 'Есть идея', mark: '✧', face: 'wink' },
  { id: 'ok', label: 'Окей', mark: '✓', face: 'wink' },
  { id: 'success', label: 'Успех', mark: '★', face: 'happy' },
  { id: 'route', label: 'Маршрут', mark: '↗', face: 'smile' },
  { id: 'service', label: 'Сервис', mark: '⚒', face: 'smile' },
  { id: 'warning', label: 'Внимание', mark: '!', face: 'worried' },
  { id: 'error', label: 'Ошибка', mark: '×', face: 'worried' },
  { id: 'wait', label: 'Подожди', mark: '⌛', face: 'focus' },
  { id: 'loading', label: 'Загружаю', mark: '↻', face: 'focus' },
  { id: 'sorry', label: 'Извини', mark: '♡', face: 'worried' },
  { id: 'thanks', label: 'Спасибо', mark: '♥', face: 'happy' },
  { id: 'support', label: 'На связи', mark: '☎', face: 'smile' },
  { id: 'done', label: 'Готово', mark: '✓', face: 'happy' },
  { id: 'search', label: 'Ищу', mark: '⌕', face: 'focus' },
  { id: 'diagnostic', label: 'Диагностика', mark: '⚙', face: 'focus' },
  { id: 'enroute', label: 'В пути', mark: '➜', face: 'smile' },
  { id: 'arrived', label: 'Прибыл', mark: '⌖', face: 'happy' },
  { id: 'question', label: 'Вопрос', mark: '?', face: 'curious' },
  { id: 'note', label: 'Записал', mark: '✎', face: 'smile' },
  { id: 'great', label: 'Отлично', mark: '★', face: 'wink' },
  { id: 'party', label: 'Ура', mark: '✳', face: 'happy' },
  { id: 'calm', label: 'Спокойно', mark: '☼', face: 'smile' },
  { id: 'explain', label: 'Объясняю', mark: '≡', face: 'smile' },
  { id: 'stop', label: 'Стоп', mark: '!', face: 'serious' },
  { id: 'important', label: 'Важно', mark: '‼', face: 'serious' },
  { id: 'solved', label: 'Решение', mark: '✓', face: 'wink' },
  { id: 'night', label: 'Доброй ночи', mark: '☾', face: 'calm' },
] as const;

export type BotReactionId = (typeof BOT_REACTIONS)[number]['id'];

const byId = new Map<string, (typeof BOT_REACTIONS)[number]>(BOT_REACTIONS.map((reaction) => [reaction.id, reaction]));

/** Choose an appropriate expression from the *bot's verified text*, not the user's prompt.
 * Risk cues take precedence: decoration must never imply a repair or booking was completed.
 */
export function botReactionFor(body: string): BotReactionId {
  const s = body.toLocaleLowerCase('ru-RU');
  if (/не продолжай движение|не продолжать движение|останови[тс]|немедленно|опасн|тормоз|рулев|возгорани|пожар/.test(s)) return 'stop';
  if (/предупрежден|осторожн|риск|внимани/.test(s)) return 'warning';
  if (/не наш[её]л|неизвестн|не смог|нет достоверн|недоступн|не подтвержд|не могу определить|не записан|не оформлен|не выполнен|не готово|не заверш[её]н/.test(s)) return 'thinking';
  if (/ошибк[аи]|неисправност|код p[0-9]|spn|fmi|dtc/.test(s)) return 'diagnostic';
  if (/записан|оформлен|выполнен|готово|успешно/.test(s)) return 'done';
  if (/маршрут|дорог|навигат|проехать/.test(s)) return 'route';
  if (/(?:^|[\s,.!?])сто(?:$|[\s,.!?])|ремонт|мастер|сервис/.test(s)) return 'service';
  if (/ищу|поиск|найти/.test(s)) return 'search';
  if (/спасибо|благодар/.test(s)) return 'thanks';
  if (/извин|сожалени/.test(s)) return 'sorry';
  if (/доброй ночи|спокойной ночи/.test(s)) return 'night';
  if (/отличн|здорово|супер/.test(s)) return 'great';
  if (/есть идея|можно попробовать|вариант решени/.test(s)) return 'idea';
  if (/важно|обязательно/.test(s)) return 'important';
  if (/давай разбер|поясню|расскажу|объясню/.test(s)) return 'explain';
  if (/вопрос|уточни|подскажи/.test(s)) return 'question';
  if (/помогу|на связи|поддержк/.test(s)) return 'support';
  if (/привет|здорово|добрый день/.test(s)) return 'hello';
  // Stable, non-random quiet expressions for ordinary messages.
  const quiet: BotReactionId[] = ['ok', 'note', 'calm', 'explain', 'hello', 'thinking'];
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = ((hash * 31) + s.charCodeAt(i)) | 0;
  return quiet[(hash >>> 0) % quiet.length];
}

export function TrakBotMascot({
  reaction = 'hello', size = 'regular', active = false, ambient = false
}: { reaction?: BotReactionId; size?: 'small'|'regular'|'large'; active?: boolean; ambient?: boolean }) {
  const info = byId.get(reaction) ?? BOT_REACTIONS[0];
  return <TrakBotGuideMascot reactTo={reaction} pose={active?'arrive':reaction==='hello'?'idle':undefined}
    size={size} ambient={ambient&&!active} title={info.label}/>;
}

export function TrakBotReactionGallery() {
  return <details className="trakbot-reactions-gallery">
    <summary>30 живых реакций помощника</summary>
    <div className="trakbot-reactions-grid">
      {BOT_REACTIONS.map((reaction) => <div key={reaction.id} className="trakbot-reaction-item">
        <TrakBotMascot reaction={reaction.id} size="small"/>
        <span>{reaction.label}</span>
      </div>)}
    </div>
    <p className="note">Реакции меняют только оформление ответа TrakBot. Статусы заявок, диагностика и деньги от них не зависят.</p>
  </details>;
}
