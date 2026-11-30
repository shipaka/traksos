import {z} from 'zod';

// These identifiers are intentionally coarse. Never accept a raw route, URL,
// query string, user ID, screenshot, request body or arbitrary error message.
export const SUPPORT_DIAGNOSTIC_SCREENS = [
  'client_home','orders','order_detail','garage','fleet','master_workspace',
  'service_workspace','tow_workspace','insurance','parts','finance',
  'support','admin_workspace','moderation','other',
] as const;
const categories=['navigation','network','timeout','server_error','display','other'] as const;
const utcTimestamp=z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  .refine(v=>{
    const ms=Date.parse(v);
    return Number.isFinite(ms)&&new Date(ms).toISOString()===v;
  });
const approved=z.object({
  consent:z.literal(true),
  screen:z.enum(SUPPORT_DIAGNOSTIC_SCREENS),
  platform:z.enum(['web','android']),
  buildSha:z.string().regex(/^[0-9a-f]{40}$/),
  capturedAt:utcTimestamp,
  category:z.enum(categories),
  // This is a user-reported correlation reference, not authorization to read
  // a diagnostic event or proof that a particular request belongs to them.
  requestId:z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/).optional(),
}).strict();
const declined=z.object({consent:z.literal(false)}).strict();
const contract=z.discriminatedUnion('consent',[approved,declined]);

export type SupportDiagnosticContext=Readonly<{
  screen:typeof SUPPORT_DIAGNOSTIC_SCREENS[number];
  platform:'web'|'android';
  buildSha:string;
  capturedAt:string;
  category:typeof categories[number];
  requestId?:string;
  provenance:'user_reported';
}>;

/** Strict allowlist, no raw data in validation errors. The caller must still
 * enforce live ticket ACL, explicit preview/consent UI and retention policy.
 * No database lookups, submission, incident assertion or logging here. */
export function parseSupportDiagnosticContext(input:unknown):SupportDiagnosticContext|null {
  const result=contract.safeParse(input);
  if(!result.success)throw new Error('invalid_support_diagnostic_context');
  const d=result.data;
  if(!d.consent)return null;
  return Object.freeze({
    screen:d.screen,platform:d.platform,buildSha:d.buildSha,
    capturedAt:d.capturedAt,category:d.category,
    ...(d.requestId===undefined?{}:{requestId:d.requestId}),
    provenance:'user_reported' as const,
  });
}
