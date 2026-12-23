import type { Member } from '@/types';

export interface LoginInput {
  username: string;
  password: string;
}

export interface RegisterInput {
  username: string;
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

/** Direct payload from backend for auth operations */
export interface AuthBackendResponse {
  user: Omit<Member, 'avatarColor'>;
  token?: string;
}
