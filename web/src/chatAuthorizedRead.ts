// WebSocket data is only an invalidation; the HTTP read is authoritative.
export function isChatInvalidation(event: any, orderId: string): boolean {
  return event?.type === 'connection_restored' ||
    ((event?.type === 'chat_hint' || event?.type === 'chat_push') && event.orderId === orderId) ||
    (event?.type === 'chat' && event.message?.order_id === orderId);
}

export type ChatSnapshot = { messages: any[]; participants: any[]; quickReplies: string[] };
export const CHAT_PAGE_SIZE = 500;
export const CHAT_MAX_MESSAGES = 5000;

export async function readAuthorizedChat(
  read: (after: number) => Promise<unknown>, current: () => boolean,
): Promise<ChatSnapshot> {
  const messages: any[] = [];
  let after = 0;
  let participants: any[] = [];
  let quickReplies: string[] = [];
  for (let page = 0; page <= CHAT_MAX_MESSAGES / CHAT_PAGE_SIZE; page++) {
    if (!current()) throw new Error('Сессия изменилась');
    const raw = await read(after);
    if (!current()) throw new Error('Сессия изменилась');
    const value = raw as Partial<ChatSnapshot> | null;
    if (!value || !Array.isArray(value.messages) || value.messages.length > CHAT_PAGE_SIZE ||
        !Array.isArray(value.participants) || !Array.isArray(value.quickReplies) ||
        value.quickReplies.some(q => typeof q !== 'string'))
      throw new Error('Некорректный ответ переписки');
    participants = value.participants;
    quickReplies = value.quickReplies;
    for (const message of value.messages) {
      if (!message || !Number.isSafeInteger(message.id) || message.id <= after ||
          typeof message.body !== 'string')
        throw new Error('Некорректная последовательность переписки');
      if (messages.length >= CHAT_MAX_MESSAGES)
        throw new Error('Переписка слишком большая для полной загрузки');
      messages.push(message);
      after = message.id;
    }
    if (value.messages.length < CHAT_PAGE_SIZE)
      return { messages, participants, quickReplies };
  }
  throw new Error('Переписка слишком большая для полной загрузки');
}

// One active read and one dirty flag per mounted binding. No retry loop on
// failure; a new explicit invalidation may request a new read.
export function createChatRefresh(options: {
  read: () => Promise<ChatSnapshot>;
  current: () => boolean;
  publish: (snapshot: ChatSnapshot) => void;
  fail: (error: unknown) => void;
  delayMs?: number;
}) {
  let disposed = false, running = false, dirty = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const valid = () => !disposed && options.current();
  const schedule = () => {
    if (!valid() || running || timer !== null || !dirty) return;
    timer = setTimeout(() => { timer = null; void run(); }, options.delayMs ?? 250);
  };
  async function run() {
    if (!valid() || running || !dirty) return;
    running = true; dirty = false;
    try {
      const snapshot = await options.read();
      if (valid()) options.publish(snapshot);
    } catch (error) {
      dirty = false;
      if (valid()) options.fail(error);
    } finally { running = false; schedule(); }
  }
  return {
    request(immediate = false) {
      if (!valid()) return;
      dirty = true;
      if (immediate && !running && timer === null) void run();
      else schedule();
    },
    dispose() {
      disposed = true; dirty = false;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
