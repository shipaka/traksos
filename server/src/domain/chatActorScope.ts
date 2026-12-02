import type { AuthUser } from '../http/router.ts';

export type ChatOrderScope = {
  client_id: string; created_by: string; performer_id: string | null; vehicle_id: string | null;
};
export type ChatActor = 'admin' | 'client' | 'performer';
export type ChatAccount = Pick<AuthUser, 'id' | 'phone' | 'roles' | 'status' | 'owner_id'>;

// Historical order participation is not a grant to a different role.
// A stale authenticated snapshot cannot acquire new privileges inside a request.
export function chatActorScope(
  request: AuthUser, current: ChatAccount | null, order: ChatOrderScope,
): ChatActor | 'driver_check' | null {
  if (!current || request.status !== 'active' || current.status !== 'active' ||
      current.id !== request.id || current.phone !== request.phone ||
      current.owner_id !== request.owner_id ||
      !Array.isArray(current.roles) || !Array.isArray(request.roles)) return null;
  const roles = [...new Set(request.roles)].sort();
  const actual = [...new Set(current.roles)].sort();
  if (roles.length !== actual.length || roles.some((role, i) => role !== actual[i])) return null;
  if (roles.includes('admin') || roles.includes('moderator')) return 'admin';
  if (order.client_id === request.id && roles.includes('client') && !current.owner_id) return 'client';
  if (order.performer_id === request.id && roles.some(role => ['master','tow','service'].includes(role)))
    return 'performer';
  if (order.created_by === request.id && roles.includes('driver') &&
      current.owner_id === order.client_id) return 'driver_check';
  return null;
}
