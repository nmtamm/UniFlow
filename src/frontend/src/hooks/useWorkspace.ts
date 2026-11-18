import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api, queryKeys } from '@/services/api';
import type { Member, Purpose, Sprint, Task } from '@/types';
import { useProjectScope } from './useProjectScope';
import { useSession } from './useSession';
import { listPurposes, listSprints } from "@/services/api/tasks";
import { listFeedback, replyFeedback } from "@/services/api/extraction";

export function useMembers() {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { scope } = useProjectScope(user_id);
  return useQuery({ queryKey: queryKeys.members, queryFn: () => api.projects.listMembers(user_id, Number(scope)) });
}

/** Looks up members by id; unknown ids resolve to undefined. */
export function useMemberLookup(): (id: number | null) => Member | undefined {
  const { data: members = [] } = useMembers();
  return useMemo(() => {
    const byId = new Map(members.map((m) => [m.id, m]));
    return (id) => (id ? byId.get(id) : undefined);
  }, [members]);
}

/** Members of the projects in the current view. */
export function useScopeMembers(): Member[] {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { scope } = useProjectScope(user_id);
  const { data: members = [] } = useMembers();
  const { data: projectMembers } = useQuery({
    queryKey: queryKeys.projectMembers,
    queryFn: () => api.projects.listProjectMembers(user_id, Number(scope)),
  });
  return useMemo(() => {
    if (!projectMembers) return members;
    const ids = new Set(projectMembers.map(Number));
    return members.filter((m) => ids.has(Number(m.id)));
  }, [members, projectMembers]);
}

export function useScopePurposes(): Purpose[] {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projectIds } = useProjectScope(user_id);

  for (const projectId of projectIds) {
    const { data: purposes = [] } = useQuery({
      queryKey: queryKeys.purposes(projectId),
      queryFn: () => listPurposes(Number(user_id), Number(projectId)),
    });
    if (purposes.length > 0) {
      return purposes;
    }
  }

  return [];
}

export function usePurposeLookup(): (id: number | null) => Purpose | undefined {
  const purposes = useScopePurposes();
  return useMemo(() => {
    const byId = new Map(purposes.map((p) => [p.id, p]));
    return (id) => (id ? byId.get(id) : undefined);
  }, [purposes]);
}

export function useScopeSprints(): Sprint[] {
  const session = useSession();
  const user_id = session?.session?.member.id;
  if (!user_id) {
    throw new Error('User ID is not available in session');
  }
  const { projectIds } = useProjectScope(user_id);

  for (const projectId of projectIds) {
    const { data: sprints = [] } = useQuery({
      queryKey: queryKeys.sprints(projectId),
      queryFn: () => listSprints(Number(user_id), Number(projectId)),
    });
    if (sprints.length > 0) {
      return sprints;
    }
  }
  return [];
}

export function useSprintLookup(): (id: number | null) => Sprint | undefined {
  const sprints = useScopeSprints();
  return useMemo(() => {
    const byId = new Map(sprints.map((s) => [s.id, s]));
    return (id) => (id ? byId.get(id) : undefined);
  }, [sprints]);
}
export function useTaskDivisionFeedback(
  user_id: number,
  project_id: number
) {
  return useQuery({
    queryKey: ['task-division-feedback', user_id, project_id],
    queryFn: () => listFeedback(user_id, project_id),
    enabled: !!user_id && !!project_id,
  });
}
export interface ReplyDivisionFeedbackPayload {
  feedbackId: number;
  reply: string;
}

export function useReplyDivisionFeedback(
  user_id: number,
  project_id: number
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: ReplyDivisionFeedbackPayload) =>
      replyFeedback(
        user_id,
        project_id,
        payload.feedbackId,
        payload
      ),

    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['task-division-feedback', user_id, project_id],
      });

      // Also invalidate the task detail, task list,
      // and inbox queries using your existing query keys.
    },
  });
}