import axios from 'axios';
import { useSessionStore } from '@/stores/sessionStore';
import type { Member, Role, Session } from '@/types';
import { validateNewPassword } from '@/utils/account';
import { ApiError, apiRoot, request } from './client';
import type {
  Account,
  AuthBackendResponse,
  ChangePasswordInput,
  DeleteAccountInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  UpdateProfileInput,
} from './dto/auth.dto';

export type * from './dto/auth.dto';

// =============================================================================
// AUTHENTICATION APIs (Direct Backend FastAPI integration)
// =============================================================================

/** Log in user via Backend */
export async function login(input: LoginInput): Promise<Session> {
  const data = await request<AuthBackendResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      username: input.username,
      password: input.password,
    }),
  });

  return {
    member: data.user,
    ...(data.token ? { token: data.token } : {}),
    role: 'member',
  };
}

/** Register new account via Backend */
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
    ...(data.token ? { token: data.token } : {}),
    role: 'member',
  };
}

/** One-click demo login for interface testing via real backend accounts */
export async function loginAsDemo(role: Role): Promise<Session> {
  const username = role === 'manager' ? 'manager_dev' : 'member_dev';
  return login({ username, password: '123456' });
}

/** Reset forgotten password via Backend */
export async function resetPassword(input: ResetPasswordInput): Promise<{ message: string }> {
  const data = await request<{ message: string }>('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });

  return data;
}

/** Check if username already exists in database */
export async function checkUsernameExist(username: string): Promise<boolean> {
  try {
    const response = await axios.get<boolean>(`${apiRoot}/auth/check-username`, {
      params: { username: username.trim() },
    });
    return response.data;
  } catch (err: unknown) {
    if (axios.isAxiosError(err)) {
      const message = err.response?.data?.detail || err.message || 'Account check failed';
      throw new Error(message);
    }
    throw err;
  }
}

// =============================================================================
// ACCOUNT MANAGEMENT APIs
// =============================================================================

/** Retrieve user account details from current authenticated session */
export async function getAccount(userId: number): Promise<Account> {
  const session = useSessionStore.getState().session;
  if (session?.member && session.member.id === userId) {
    return {
      id: session.member.id,
      full_name: session.member.fullName || session.member.name,
    };
  }
  return {
    id: userId,
    full_name: session?.member?.fullName || session?.member?.name || '',
  };
}

/** Update user's full name in database */
export async function updateProfile(input: UpdateProfileInput): Promise<Member> {
  const updatedMember = await request<Member>(`/api/auth/profile/${input.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      full_name: input.full_name,
    }),
  });

  return updatedMember;
}

/** Change password for logged in user */
export async function changePassword(input: ChangePasswordInput): Promise<{ changed: true }> {
  const passwordError = validateNewPassword(input.newPassword);
  if (passwordError) throw new ApiError(passwordError, 400);
  if (input.newPassword === input.currentPassword) {
    throw new ApiError('Choose a password you are not using now.', 400);
  }

  try {
    await request<{ success: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        user_id: input.userId,
        current_password: input.currentPassword,
        new_password: input.newPassword,
      }),
    });
    return { changed: true };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      throw new ApiError('Change password is not supported by the backend yet.', 404);
    }
    throw err;
  }
}

/** Delete account for logged in user */
export async function deleteAccount(input: DeleteAccountInput): Promise<{ deleted: true }> {
  try {
    await request<{ success: boolean }>(`/api/auth/users/${input.userId}`, {
      method: 'DELETE',
      body: JSON.stringify({ password: input.password }),
    });
    return { deleted: true };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      throw new ApiError('Account deletion is not supported by the backend yet.', 404);
    }
    throw err;
  }
}
