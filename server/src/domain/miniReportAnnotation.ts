import { z } from 'zod';

const uuid = z.string().uuid().transform(v => v.toLowerCase());
const epoch = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const instant = z.number().int().min(0).max(8_640_000_000_000_000);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const scope = z.object({
  kind: z.enum(['truck', 'trailer', 'order']),
  id: uuid,
}).strict();
const binding = z.object({
  reportOwnerId: uuid, reportId: uuid, organizationId: uuid, scope,
  authorityEpoch: epoch, reportDigest: digest,
}).strict();
const comment = z.string().trim().min(1).max(2000)
  .refine(v => !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v));
export const miniAnnotationRequestSchema = z.object({
  operationId: uuid, reportId: uuid, comment: comment.optional(),
  photoIds: z.array(uuid).max(5).default([]),
  observedAt: instant,
}).strict().superRefine((v, ctx) => {
  if (!v.comment && !v.photoIds.length)
    ctx.addIssue({code: 'custom', message: 'Empty annotation'});
  if (new Set(v.photoIds).size !== v.photoIds.length)
    ctx.addIssue({code: 'custom', message: 'Duplicate photo'});
});
export const miniAnnotationEventSchema = binding.extend({
  operationId: uuid, actorId: uuid, comment: comment.optional(),
  photoIds: z.array(uuid).max(5), observedAt: instant, acceptedAt: instant,
}).strict();
const authoritySchema = binding.extend({
  actorId: uuid, canAnnotate: z.literal(true), now: instant,
}).strict();
const photoSchema = binding.extend({
  id: uuid, uploadedBy: uuid, state: z.literal('protected_verified'),
  mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
}).strict();

export type MiniAnnotationEvent = z.infer<typeof miniAnnotationEventSchema>;
export type MiniAnnotationDecision =
  | { kind: 'append'; event: MiniAnnotationEvent }
  | { kind: 'replay'; operationId: string }
  | { kind: 'unavailable' | 'conflict' | 'invalid' | 'capacity' };

const sameBinding = (a: z.infer<typeof binding>, b: z.infer<typeof binding>) =>
  a.reportOwnerId === b.reportOwnerId && a.reportId === b.reportId &&
  a.organizationId === b.organizationId && a.scope.kind === b.scope.kind &&
  a.scope.id === b.scope.id && a.authorityEpoch === b.authorityEpoch &&
  a.reportDigest === b.reportDigest;

// Candidate pure gate. All arguments except request come from trusted server
// providers under one transaction. This is not a storage or authorization provider.
export function planMiniReportAnnotation(input: {
  request: unknown;
  authority: unknown;
  history: unknown;
  historyComplete: boolean;
  verifiedPhotos: unknown;
}): MiniAnnotationDecision {
  const request = miniAnnotationRequestSchema.safeParse(input.request);
  if (!request.success) return {kind: 'invalid'};
  const a = authoritySchema.safeParse(input.authority);
  if (!a.success || a.data.reportId !== request.data.reportId ||
      input.historyComplete !== true) return {kind: 'unavailable'};
  const r = request.data, auth = a.data;
  if (r.observedAt > auth.now) return {kind: 'invalid'};
  // Bounds are conservative candidate defaults; no silent truncation.
  if (!Array.isArray(input.history) || input.history.length > 500)
    return {kind: 'unavailable'};
  const history = z.array(miniAnnotationEventSchema).safeParse(input.history);
  if (!history.success) return {kind: 'unavailable'};
  const ids = new Set<string>();
  for (const e of history.data) {
    // All historical entries must belong to this exact report; historical
    // epochs may differ and must not be rewritten or reused.
    if (e.reportOwnerId !== auth.reportOwnerId || e.reportId !== auth.reportId ||
        e.reportDigest !== auth.reportDigest || ids.has(e.operationId) ||
        e.observedAt > e.acceptedAt || e.acceptedAt > auth.now ||
        (!e.comment && !e.photoIds.length) ||
        new Set(e.photoIds).size !== e.photoIds.length)
      return {kind: 'unavailable'};
    ids.add(e.operationId);
  }
  const old = history.data.find(e => e.operationId === r.operationId);
  if (old) {
    if (!sameBinding(old, auth) || old.actorId !== auth.actorId ||
        old.observedAt !== r.observedAt || old.comment !== r.comment ||
        old.photoIds.length !== r.photoIds.length ||
        old.photoIds.some((id, i) => id !== r.photoIds[i]))
      return {kind: 'conflict'};
  } else if (history.data.length === 500) return {kind: 'capacity'};
  // Even a replay requires current scope and photo authorization; never return
  // historical comment/photo data on the replay path.
  if (!Array.isArray(input.verifiedPhotos) || input.verifiedPhotos.length !== r.photoIds.length)
    return {kind: 'unavailable'};
  const photos = z.array(photoSchema).safeParse(input.verifiedPhotos);
  if (!photos.success) return {kind: 'unavailable'};
  const photoIds = new Set<string>();
  for (const p of photos.data) {
    if (!sameBinding(p, auth) || p.uploadedBy !== auth.actorId ||
        !r.photoIds.includes(p.id) || photoIds.has(p.id)) return {kind: 'unavailable'};
    photoIds.add(p.id);
  }
  if (old) return {kind: 'replay', operationId: r.operationId};
  const {canAnnotate: _canAnnotate, now, ...bound} = auth;
  return {kind: 'append', event: {
    ...bound, operationId: r.operationId, observedAt: r.observedAt,
    acceptedAt: now, comment: r.comment, photoIds: [...r.photoIds],
  }};
}
