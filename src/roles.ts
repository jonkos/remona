import type { UserRole } from './types.js';

export const ALL_ROLES: UserRole[] = ['owner', 'admin', 'editor', 'analyst', 'member', 'viewer'];
export const INVITABLE_ROLES: UserRole[] = ['admin', 'editor', 'analyst', 'member', 'viewer'];
export const READ_ONLY_ROLES = new Set<UserRole>(['analyst', 'viewer']);

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  owner: 'Full access including billing, workspace deletion and role management.',
  admin: 'Manage demos, team, billing, keys, domains and integrations.',
  editor: 'Create and edit demos, links, knowledge, findings and publish changes.',
  member: 'Legacy editor role: same demo editing access as editor.',
  analyst: 'Read-only analytics, sessions and audit export; cannot change demos or workspace settings.',
  viewer: 'Read-only dashboard access to demos, sessions and analytics.',
};

export function normalizeRole(value: unknown, fallback: UserRole = 'member'): UserRole {
  const raw = String(value || '').trim().toLowerCase();
  return (ALL_ROLES as string[]).includes(raw) ? (raw as UserRole) : fallback;
}

export function invitableRole(value: unknown, fallback: UserRole = 'member'): Exclude<UserRole, 'owner'> {
  const role = normalizeRole(value, fallback === 'owner' ? 'member' : fallback);
  return role === 'owner' ? 'admin' : role;
}

export function isStaffRole(role: UserRole | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export function isReadOnlyRole(role: UserRole | undefined): boolean {
  return Boolean(role && READ_ONLY_ROLES.has(role));
}

export function rolePermissions(role: UserRole): string[] {
  const read = ['demos:read', 'sessions:read', 'analytics:read', 'findings:read', 'links:read'];
  if (role === 'owner' || role === 'admin') {
    return [
      ...read,
      'demos:write',
      'links:write',
      'findings:write',
      'team:manage',
      'billing:manage',
      'keys:manage',
      'domains:manage',
      'scim:manage',
      'audit:read',
      'audit:export',
      'integrations:manage',
    ];
  }
  if (role === 'editor' || role === 'member') {
    return [...read, 'demos:write', 'links:write', 'findings:write'];
  }
  if (role === 'analyst') return [...read, 'audit:read', 'audit:export'];
  return read;
}
