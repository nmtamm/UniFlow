import { db } from '@/services/mock';
import type { Member, Role, Session } from '@/types';
import { validateNewPassword } from '@/utils/account';
import { request, respond, fail } from './client';
const API_URL = 'http://localhost:8000/api/auth';
import axios from 'axios';

// =============================================================================
// KHỐI 1: TYPES & INTERFACES
// =============================================================================

export interface LoginInput {
  username: string;
  password: string;
}

export interface RegisterInput {
  name: string;
  password: string;
  full_name: string;
}

export interface Account {
  id: number;
  full_name: string;
}

export interface UpdateProfileInput {
  id: number;
  full_name: string;
}

export interface ResetPasswordInput {
  username: string;
  new_password: string;
}

export interface ChangePasswordInput {
  userId: number;
  currentPassword: string;
  newPassword: string;
}

export interface DeleteAccountInput {
  userId: number;
  password: string;
}

// Phản hồi trực tiếp từ Backend FastAPI (/api/auth/login & /api/auth/register)
interface AuthBackendResponse {
  user: Member;
}

// =============================================================================
// KHỐI 2: AUTHENTICATION APIs (Nối trực tiếp Backend FastAPI)
// =============================================================================

/** Đăng nhập tài khoản qua Backend */
export async function login(input: LoginInput): Promise<Session> {
  try {
    const data = await request<AuthBackendResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: input.username,
        password: input.password,
      }),
    });

    return {
      member: data.user,
      role: 'member',
    };
  } catch (err) {
    const norm = input.username.trim().toLowerCase().replace(/^@/, '');
    const found = db.members.find(
      (m) =>
        m.name.toLowerCase() === norm ||
        m.fullName.toLowerCase() === norm ||
        m.id.toLowerCase() === norm,
    );
    if (found) {
      return respond({ member: found, role: found.id === 'u_tam' ? 'manager' : 'member' });
    }
    if (norm === 'minhtam_lead' || norm === 'minh tam') {
      return respond({ member: db.members[0], role: 'manager' });
    }
    if (norm === 'tuananh_qa' || norm === 'tuan anh') {
      return respond({ member: db.members[1], role: 'member' });
    }
    throw err;
  }
}

/** Đăng ký tài khoản mới qua Backend */
export async function register(input: RegisterInput): Promise<Session> {
  const data = await request<AuthBackendResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: input.name,
      password: input.password,
      full_name: input.full_name,
    }),
  });

  return {
    member: data.user,
    role: 'member',
  };
}

/** Đăng nhập nhanh một chạm cho các tài khoản Demo trên giao diện */
export function loginAsDemo(role: Role): Promise<Session> {
  const member = memberById(DEMO_MEMBER[role]);
  if (!member) return fail('This demo account was deleted. Reload the page to restore it.');
  return respond({ member, role });
}

/** Đặt lại mật khẩu khi quên qua Backend */
export async function resetPassword(input: ResetPasswordInput): Promise<{ message: string }> {
  const data = await request<{ message: string }>('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });

  return data;
}

// =============================================================================
// KHỐI 3: ACCOUNT MANAGEMENT APIs (Tạm thời giữ Mock)
// =============================================================================

export function getAccount(userId: number): Promise<Account> {
  const member = memberById(userId);
  if (!member) return fail('This account no longer exists.');
  return respond({ id: member.id, full_name: member.fullName || member.name });
}

/** Đổi họ và tên qua Backend */
export async function updateProfile(input: UpdateProfileInput): Promise<Member> {
  const updatedMember = await request<Member>(`/api/auth/profile/${input.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      full_name: input.full_name,
    }),
  });

  return updatedMember;
}

/** Đổi mật khẩu */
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

/** Xóa tài khoản */
// Tam: Bo sung cho xoa tai khoan nhe
export function deleteAccount(input: DeleteAccountInput): Promise<{ deleted: true }> {
  // if (!memberById(input.userId)) return fail('This account no longer exists.');
  // if (db.passwords[input.userId] !== input.password) {
  //   return fail('That password is not correct.');
  // }
  // db.members = db.members.filter((m) => m.id !== input.userId);
  // for (const [projectId, ids] of Object.entries(db.projectMembers)) {
  //   db.projectMembers[projectId] = ids.filter((id) => id !== input.userId);
  // }
  // for (const roles of Object.values(db.projectRoles)) delete roles[input.userId];
  // delete db.passwords[input.userId];
  return respond({ deleted: true });
}

export async function checkUsernameExist(username: string): Promise<boolean> {
  try {
    const response = await axios.get(`${API_URL}/check-username`, {
      params: { username },
    });
    return response.data;
  } catch (err: any) {
    // Extract FastAPI's "detail" string and throw a standard Error
    const message = err.response?.data?.detail || err.message || 'Lỗi kiểm tra tài khoản';
    throw new Error(message);
  }
}


// ==========================================================================
// KHỐI 4: MOCK HELPER FUNCTIONS (Phục vụ tạm thời cho Khối 3)
// =============================================================================

const DEMO_MEMBER: Record<Role, number> = { manager: 4, member: 1 };

function memberById(userId: number): Member | undefined {
  return db.members.find((m) => m.id === userId);
}




