import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/hooks/useSession';
import { useToast } from '@/hooks/useToast';
import type { Session } from '@/types';

/** Signs in with whatever the given api call returns, then opens the workspace. */
export function useSignIn<TInput>(call: (input: TInput) => Promise<Session>, remember = true) {
  const { signIn } = useSession();
  const navigate = useNavigate();
  const showToast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: (session) => {
      signIn(session, remember);
      queryClient.invalidateQueries();
      const roleLabel = session.role === 'manager' ? 'Manager' : 'Member';
      showToast(`Signed in as ${session.member.name} (${roleLabel}).`, 'success');
      navigate('/dashboard', { replace: true });
    },
  });
}
