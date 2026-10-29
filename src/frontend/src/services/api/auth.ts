import { db, nextId } from '@/services/mock';
import type { Member, Role, Session } from '@/types';
import { fail, respond } from './client';

export interface LoginInput {
  email: string;
  password: string;
  role: Role;
}

export interface RegisterInput {
  fullName: string;
  handle: string;
  email: string;
  password: string;
  role: Role;
}

const DEMO_MEMBER: Record<Role, string> = { manager: 'u_tam', member: 'u_anh' };

export function login(input: LoginInput): Promise<Session> {
  const email = input.email.trim().toLowerCase();
  const member = db.members.find((m) => m.email.toLowerCase() === email);
  if (!member) return fail('No UniFlow account uses this email.');
  if (!input.password) return fail('Enter your password.');
  return respond({ member, role: input.role });
}

/** One-click sign-in for the two demo personas. */
export function loginAsDemo(role: Role): Promise<Session> {
  const member = db.members.find((m) => m.id === DEMO_MEMBER[role])!;
  return respond({ member, role });
}

export function register(input: RegisterInput): Promise<Session> {
  const fullName = input.fullName.trim();
  const email = input.email.trim();
  if (!fullName || !email) return fail('Enter your full name and email.');
  if (db.members.some((m) => m.email.toLowerCase() === email.toLowerCase())) {
    return fail('An account with this email already exists.');
  }
  const words = fullName.split(/\s+/);
  const name = words.slice(-2).join(' ');
  const member: Member = {
    id: nextId('u_'),
    name,
    fullName,
    email,
    handle: input.handle.trim() || `@${words[words.length - 1].toLowerCase()}`,
    initials: words
      .slice(-2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join(''),
    avatarColor: '#4361EE',
    focus: input.role === 'manager' ? 'Manager' : 'Member',
    skills: [],
    strongPurposes: [],
    velocity: 0,
    skillFit: 0,
    defaultRole: input.role,
  };
  db.members.push(member);
  for (const ids of Object.values(db.projectMembers)) ids.push(member.id);
  return respond({ member, role: input.role });
}
