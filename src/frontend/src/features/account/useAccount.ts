import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/hooks/useSession';
import { useToast } from '@/hooks/useToast';
import {
  api,
  queryKeys,
  type ChangePasswordInput,
  type DeleteAccountInput,
  type UpdateProfileInput,
} from '@/services/api';

/** The signed-in user's record (id, name). */
export function useAccount(userId: number) {
  return useQuery({
    queryKey: queryKeys.account(userId),
    queryFn: () => api.auth.getAccount(userId),
  });
}

export function useUpdateProfile() {
  const { session, signIn } = useSession();
  const queryClient = useQueryClient();
  const showToast = useToast();
  return useMutation({
    mutationFn: (input: UpdateProfileInput) => api.auth.updateProfile(input),
    onSuccess: (member) => {
      // Keep the stored session in step so the sidebar and greetings show the new name.
      if (session) signIn({ ...session, member });
      queryClient.invalidateQueries({ queryKey: queryKeys.account(member.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.members });
      showToast('Profile saved.', 'success');
    },
  });
}

export function useChangePassword() {
  const showToast = useToast();
  return useMutation({
    mutationFn: (input: ChangePasswordInput) => api.auth.changePassword(input),
    onSuccess: () => showToast('Password changed. Use it next time you sign in.', 'success'),
  });
}

export function useDeleteAccount() {
  const { signOut } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const showToast = useToast();
  return useMutation({
    mutationFn: (input: DeleteAccountInput) => api.auth.deleteAccount(input),
    onSuccess: () => {
      signOut();
      queryClient.clear();
      navigate('/login', { replace: true });
      const message =
        import.meta.env.MODE === 'prototype'
          ? 'Demo complete. You can sign in again with the same account.'
          : 'Your account was deleted.';
      showToast(message, 'info');
    },
  });
}
