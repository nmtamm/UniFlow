import { db, nextId } from '@/services/mock';
import type { Member, Role, Session } from '@/types';
import { fail, respond } from './client';

export interface LoginInput {
  username: string;
  email?: string;
  password: string;
  role?: Role;
}

export interface RegisterInput {
  username: string;
  password: string;
  fullName?: string;
  handle?: string;
  email?: string;
  role?: Role;
}

const DEMO_MEMBER: Record<Role, string> = { manager: 'u_tam', member: 'u_anh' };

export function login(input: LoginInput): Promise<Session> {
  const identifier = (input.username || input.email || '').trim().toLowerCase();
  const member = db.members.find((m) => {
    const handleClean = m.handle.replace(/^@/, '').toLowerCase();
    const handleRaw = m.handle.toLowerCase();
    const emailClean = m.email.toLowerCase();
    const emailUser = m.email.split('@')[0]?.toLowerCase();
    return (
      handleClean === identifier ||
      handleRaw === identifier ||
      m.id.toLowerCase() === identifier ||
      m.name.toLowerCase() === identifier ||
      m.fullName.toLowerCase() === identifier ||
      emailClean === identifier ||
      emailUser === identifier
    );
  });
  if (!member) return fail('No UniFlow account uses this username.');
  if (!input.password) return fail('Enter your password.');
  const role = input.role ?? member.defaultRole ?? 'member';
  return respond({ member, role });
}

/** One-click sign-in for the two demo personas. */
export function loginAsDemo(role: Role): Promise<Session> {
  const member = db.members.find((m) => m.id === DEMO_MEMBER[role])!;
  return respond({ member, role });
}

export function register(input: RegisterInput): Promise<Session> {
  const username = input.username.trim();
  if (!username) return fail('Enter your username.');
  if (!input.password) return fail('Enter your password.');

  const cleanUsername = username.replace(/^@/, '').toLowerCase();
  const exists = db.members.some((m) => {
    const handleClean = m.handle.replace(/^@/, '').toLowerCase();
    return (
      handleClean === cleanUsername ||
      m.id.toLowerCase() === cleanUsername ||
      (m.email && m.email.split('@')[0]?.toLowerCase() === cleanUsername)
    );
  });
  if (exists) {
    return fail('An account with this username already exists.');
  }

  const role: Role = input.role ?? 'member';
  const handle = username.startsWith('@') ? username : `@${username}`;
  const fullName = input.fullName?.trim() || username;
  const words = fullName.split(/\s+/);
  const name = words.slice(-2).join(' ') || username;
  const initials =
    words
      .slice(-2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || username.slice(0, 2).toUpperCase();

  const member: Member = {
    id: nextId('u_'),
    name,
    fullName,
    email: input.email?.trim() || `${cleanUsername}@workspace.local`,
    handle,
    initials,
    avatarColor: '#4361EE',
    focus: role === 'manager' ? 'Manager' : 'Member',
    skills: [],
    strongPurposes: [],
    velocity: 0,
    skillFit: 0,
    defaultRole: role,
  };
  db.members.push(member);
  for (const ids of Object.values(db.projectMembers)) ids.push(member.id);
  return respond({ member, role });
}
