import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, queryKeys } from '@/services/api';
import { useProjectScopeStore } from '@/stores/projectScopeStore';
import type { Project, ProjectApiKeys, ProjectSettings, ProjectSettingsDraft } from '@/types';
import {
  settingsAiLimitsLocked,
  type ProjectMemberAssignment,
} from '@/services/api/projectSettings';

/** The project's current configuration. */
export function useProjectSettings(userId: number, projectId: number, previewProject?: Project) {
  return useQuery({
    queryKey: queryKeys.projectSettings(projectId),
    queryFn: () => api.projectSettings.getProjectSettings(userId, projectId, previewProject),
    enabled: Number.isInteger(projectId) && projectId > 0,
  });
}

/** The project's members, managers first. */
export function useProjectSettingsMembers(user_id: number, projectId: number) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.projectSettingsMembers(projectId),
    queryFn: () => api.projectSettings.listSettingsMembers(user_id, projectId),
    enabled: Number.isInteger(projectId) && projectId > 0,
    refetchInterval: 30000,
  });
  // A member can accept in another session while the manager is editing settings.
  const memberCount = query.data?.length;
  useEffect(() => {
    if (memberCount === undefined) return;
    queryClient.setQueryData<ProjectSettings>(queryKeys.projectSettings(projectId), (settings) =>
      settings && settings.memberCount !== memberCount ? { ...settings, memberCount } : settings,
    );
  }, [memberCount, projectId, queryClient]);
  return query;
}

export function usePendingInvitations(userId: number, projectId: number) {
  return useQuery({
    queryKey: queryKeys.projectInvitations(projectId),
    queryFn: () => api.projectSettings.listPendingInvitations(userId, projectId),
    refetchInterval: 30000,
  });
}

/**
 * Account names matching what has been typed. Held briefly so arrowing through the
 * suggestions does not refetch.
 */
export function useUsernameSearch(query: string, enabled: boolean) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: queryKeys.usernameSearch(trimmed),
    queryFn: () => api.projectSettings.searchUsernames(trimmed),
    enabled: enabled && trimmed.length >= 2,
    staleTime: 30_000,
  });
}

/**
 * Saves a subset of the settings. The summary and reminder screens read two of these
 * fields through their own endpoints, so their caches are dropped on every write.
 */
export function useSaveProjectSettings(userId: number, projectId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: Partial<ProjectSettingsDraft>) =>
      api.projectSettings.updateProjectSettings(userId, projectId, changes),
    // Let a failure land in the form rather than pausing the save behind a locked screen.
    networkMode: 'always',
    onSuccess: (saved: ProjectSettings) => {
      queryClient.setQueryData(queryKeys.projectSettings(projectId), saved);
      queryClient.invalidateQueries({ queryKey: queryKeys.summarySettings(projectId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.reminderSettings(projectId) });
      // The sidebar switcher and every scope label show the project name.
      queryClient.invalidateQueries({ queryKey: queryKeys.projects });
    },
    onError: (error) => {
      if (settingsAiLimitsLocked(error)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.projectApiKeys(projectId) });
        void queryClient.invalidateQueries({ queryKey: queryKeys.projectSettings(projectId) });
      }
    },
  });
}

/** Invites selected platform accounts in one server transaction. */
export function useAddProjectMembers(userId: number, projectId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (members: ProjectMemberAssignment[]) =>
      api.projectSettings.addProjectMembers(userId, projectId, members),
    networkMode: 'always',
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.projectInvitations(projectId) }),
  });
}

/** Removes one member from the project. */
export function useRemoveProjectMember(userId: number, projectId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (target_userId: number) => api.projectSettings.removeProjectMember(userId, projectId, target_userId),
    networkMode: 'always',
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.projectSettingsMembers(projectId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.projectSettings(projectId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.members });
      queryClient.invalidateQueries({ queryKey: queryKeys.projectMembers });
      // Removing a member deletes their project tasks.
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
    },
  });
}

/**
 * Deletes the project. The active scope is reset first, so no screen keeps reading a
 * project the server no longer has.
 */
export function useDeleteProject(userId: number, projectId: number) {
  const queryClient = useQueryClient();
  const resetScope = useProjectScopeStore((s) => s.resetScope);
  return useMutation({
    mutationFn: () => api.projectSettings.deleteProject(userId, projectId),
    networkMode: 'always',
    onSuccess: () => {
      resetScope();
      queryClient.removeQueries({ queryKey: queryKeys.projectSettings(projectId) });
      queryClient.removeQueries({ queryKey: queryKeys.projectSettingsMembers(projectId) });
      queryClient.removeQueries({ queryKey: queryKeys.projectInvitations(projectId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      queryClient.invalidateQueries({ queryKey: queryKeys.members });
      queryClient.invalidateQueries({ queryKey: queryKeys.projectMembers });
      // The project's tasks, summaries and notifications go with it.
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      queryClient.invalidateQueries({ queryKey: queryKeys.inbox });
    },
  });
}

/** The project's own AI provider keys, oldest first. */
export function useProjectApiKeys(userId: number, projectId: number) {
  return useQuery({
    queryKey: queryKeys.projectApiKeys(projectId),
    queryFn: () => api.projectApiKey.listProjectApiKeys(userId, projectId),
    enabled: Number.isInteger(projectId) && projectId > 0,
  });
}

/**
 * Asks the server whether a pasted key works, storing nothing. The client cannot answer
 * this itself: a Google AI Studio key has no shape the browser can rely on, and only
 * the provider knows whether a key is live. A refused key resolves with
 * `valid: false`, so a rejection is read from the verdict, not from an error.
 */
export function useValidateApiKey(userId: number) {
  return useMutation({
    mutationFn: (apiKey: string) => api.projectApiKey.validateApiKey(userId, apiKey),
    networkMode: 'always',
  });
}

/** Adds one key and refreshes the settings tied to the project’s AI limits. */
export function useAddProjectApiKey(userId: number, projectId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (apiKey: string) => api.projectApiKey.addProjectApiKey(userId, projectId, apiKey),
    networkMode: 'always',
    onSuccess: async (keys: ProjectApiKeys) => {
      const queryKey = queryKeys.projectApiKeys(projectId);
      // A GET that started before the POST may still contain the old key list.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, keys);
      await queryClient.invalidateQueries({ queryKey: queryKeys.projectSettings(projectId) });
    },
  });
}

/** Removes one key. Removing the last one sends the AI limits back to their defaults. */
export function useRemoveProjectApiKey(userId: number, projectId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (keyId: number) => api.projectApiKey.removeProjectApiKey(userId, projectId, keyId),
    networkMode: 'always',
    onSuccess: async () => {
      const queryKey = queryKeys.projectApiKeys(projectId);
      await queryClient.cancelQueries({ queryKey });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey }),
        queryClient.invalidateQueries({ queryKey: queryKeys.projectSettings(projectId) }),
      ]);
    },
  });
}
