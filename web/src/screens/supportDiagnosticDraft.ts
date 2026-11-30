// Pure client-side allowlist. The server remains authoritative.
// A new draft object is required for each new ticket/session/capture.
const screens = ['client_home','orders','order_detail','garage','fleet','master_workspace',
  'service_workspace','tow_workspace','insurance','parts','finance','support',
  'admin_workspace','moderation','other'] as const;
const categories = ['navigation','network','timeout','server_error','display','other'] as const;
export type SupportDiagnosticDraft = Readonly<{
  screen: typeof screens[number]; platform: 'web'|'android'; buildSha: string;
  capturedAt: string; category: typeof categories[number]; requestId?: string;
}>;
const fields = ['screen','platform','buildSha','capturedAt','category','requestId'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function member<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value);
}
export function makeSupportDiagnosticDraft(input: unknown): SupportDiagnosticDraft|null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const x = input as Record<string,unknown>;
  if (Object.keys(x).some(key=>!fields.includes(key))) return null;
  const {screen,platform,buildSha,capturedAt,category,requestId} = x;
  if (!member(screens,screen) || !member(['web','android'] as const,platform) ||
      !member(categories,category) || typeof buildSha !== 'string' || !/^[0-9a-f]{40}$/.test(buildSha) ||
      typeof capturedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(capturedAt) ||
      !Number.isFinite(Date.parse(capturedAt)) || new Date(Date.parse(capturedAt)).toISOString() !== capturedAt ||
      (requestId !== undefined && (typeof requestId !== 'string' || !uuid.test(requestId)))) return null;
  return Object.freeze({screen,platform,buildSha,capturedAt,category,
    ...(requestId === undefined ? {} : {requestId})});
}
// Only the exact currently displayed immutable snapshot may be submitted.
// The caller must clear both draft and approval on ticket/account/role change.
export function supportDiagnosticPayload(draft: SupportDiagnosticDraft|null, approved: SupportDiagnosticDraft|null) {
  if (!draft || draft !== approved || !Object.isFrozen(draft)) return {consent:false as const};
  const safe = makeSupportDiagnosticDraft(draft);
  return safe ? {consent:true as const,...safe} : {consent:false as const};
}
