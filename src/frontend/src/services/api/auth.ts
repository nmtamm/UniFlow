import { db, nextId } from '@/services/mock';
import type { Member, Role, Session } from '@/types';
import { initialsFor, validateName, validateNewPassword } from '@/utils/account';
import { fail, respond } from './client';

export interface LoginInput {
  username: string;
  email?: string;
  password: string;
  role?: Role;
}

export interface RegisterInput {
  /** The User record's `name`; it is also what the person signs in with. */
  name: string;
  password: string;
  email?: string;
  role?: Role;
}

/** The User record as the client sees it: the password never leaves the server. */
export interface Account {
  id: string;
  name: string;
}

export interface UpdateProfileInput {
  userId: string;
  name: string;
}

export interface ChangePasswordInput {
  userId: string;
  currentPassword: string;
  newPassword: string;
}

export interface DeleteAccountInput {
  userId: string;
  password: string;
}

const DEMO_MEMBER: Record<Role, string> = { manager: 'u_tam', member: 'u_anh' };

function findMember(identifier: string): Member | undefined {
  const id = identifier.trim().replace(/^@/, '').toLowerCase();
  if (!id) return undefined;
  return db.members.find(
    (m) =>
      m.handle.replace(/^@/, '').toLowerCase() === id ||
      m.id.toLowerCase() === id ||
      m.name.toLowerCase() === id ||
      m.fullName.toLowerCase() === id ||
      m.email.toLowerCase() === id ||
      m.email.split('@')[0]?.toLowerCase() === id,
  );
}

/** Names sign people in, so two accounts cannot share one. */
function nameTaken(name: string, exceptId?: string): boolean {
  const other = findMember(name);
  return !!other && other.id !== exceptId;
}

function memberById(userId: string): Member | undefined {
  return db.members.find((m) => m.id === userId);
}

export function login(input: LoginInput): Promise<Session> {
  const member = findMember(input.username || input.email || '');
  if (!member) return fail('No UniFlow account uses this name.');
  if (!input.password) return fail('Enter your password.');
  if (db.passwords[member.id] !== input.password) return fail('That password is not correct.');
  const role = input.role ?? member.defaultRole ?? 'member';
  return respond({ member, role });
}

/** One-click sign-in for the two demo personas. */
export function loginAsDemo(role: Role): Promise<Session> {
  const member = memberById(DEMO_MEMBER[role]);
  if (!member) return fail('This demo account was deleted. Reload the page to restore it.');
  return respond({ member, role });
}

export function register(input: RegisterInput): Promise<Session> {
  const nameError = validateName(input.name);
  if (nameError) return fail(nameError);
  const passwordError = validateNewPassword(input.password);
  if (passwordError) return fail(passwordError);

  const name = input.name.trim();
  if (nameTaken(name)) return fail('An account with this name already exists.');

  const role: Role = input.role ?? 'member';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const member: Member = {
    id: nextId('u_'),
    name,
    fullName: name,
    email: input.email?.trim() || `${slug}@workspace.local`,
    handle: `@${slug}`,
    initials: initialsFor(name),
    avatarColor: '#4361EE',
    focus: role === 'manager' ? 'Manager' : 'Member',
    skills: [],
    strongPurposes: [],
    velocity: 0,
    skillFit: 0,
    defaultRole: role,
  };
  db.members.push(member);
  db.passwords[member.id] = input.password;
  for (const ids of Object.values(db.projectMembers)) ids.push(member.id);
  return respond({ member, role });
}

export function getAccount(userId: string): Promise<Account> {
  const member = memberById(userId);
  if (!member) return fail('This account no longer exists.');
  return respond({ id: member.id, name: member.name });
}

/** Renames the account; returns the updated member so the session can be refreshed. */
export function updateProfile(input: UpdateProfileInput): Promise<Member> {
  const member = memberById(input.userId);
  if (!member) return fail('This account no longer exists.');
  const nameError = validateName(input.name);
  if (nameError) return fail(nameError);
  const name = input.name.trim();
  if (nameTaken(name, member.id)) return fail('Another account already uses this name.');

  member.name = name;
  member.fullName = name;
  member.initials = initialsFor(name);
  return respond(member);
}

export function changePassword(input: ChangePasswordInput): Promise<{ changed: true }> {
  if (!memberById(input.userId)) return fail('This account no longer exists.');
  if (db.passwords[input.userId] !== input.currentPassword) {
    return fail('Your current password is not correct.');
  }
  const passwordError = validateNewPassword(input.newPassword);
  if (passwordError) return fail(passwordError);
  if (input.newPassword === input.currentPassword) {
    return fail('Choose a password you are not using now.');
  }
  db.passwords[input.userId] = input.newPassword;
  return respond({ changed: true });
}

/**
 * Removes the account and its project memberships. Tasks stay on the board; reassigning them
 * is left to the backend's data-access rules.
 */
export function deleteAccount(input: DeleteAccountInput): Promise<{ deleted: true }> {
  if (!memberById(input.userId)) return fail('This account no longer exists.');
  if (db.passwords[input.userId] !== input.password) {
    return fail('That password is not correct.');
  }
  db.members = db.members.filter((m) => m.id !== input.userId);
  for (const [projectId, ids] of Object.entries(db.projectMembers)) {
    db.projectMembers[projectId] = ids.filter((id) => id !== input.userId);
  }
  for (const roles of Object.values(db.projectRoles)) delete roles[input.userId];
  delete db.passwords[input.userId];
  return respond({ deleted: true });
}
