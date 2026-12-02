// A local reconnect key, not an authorization grant. UI tabs are not roles.
export type RealtimeProfile = { id: string; owner_id?: string | null; roles: readonly string[] };
export function realtimeProfileScope(profile: RealtimeProfile | null, confirmed: boolean): string | null {
  if (!confirmed || !profile || typeof profile.id !== 'string' || !profile.id ||
      !Array.isArray(profile.roles) || !profile.roles.length ||
      profile.roles.some(role => typeof role !== 'string' || !role) ||
      (profile.owner_id != null && typeof profile.owner_id !== 'string')) return null;
  return JSON.stringify([profile.id, profile.owner_id ?? null, [...new Set(profile.roles)].sort()]);
}
