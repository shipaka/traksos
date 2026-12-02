// Opt-in wire contract for chat invalidation, not authorization or delivery
// confirmation. Keep the legacy payload until the APK rollout is verified.
export function chatHintMode(params: URLSearchParams): boolean | null {
  const values = params.getAll('hints');
  if (values.length === 0) return false;
  return values.length === 1 && values[0] === '1' ? true : null;
}

export function projectChatHint(event: Record<string, unknown>): Record<string, unknown> | null {
  if (event.type !== 'chat') return event;
  const message = event.message;
  if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
  const id = (message as Record<string, unknown>).order_id;
  // Canonical order IDs are UUIDs; do not copy arbitrary producer text.
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    return null;
  return { type: 'chat_hint', orderId: id };
}
