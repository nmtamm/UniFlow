import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, queryKeys } from '@/services/api';
import { ApiError } from '@/services/api/client';
import { listPerformanceReviewMembers, listPerformanceReviewTasks } from '@/services/api/performanceReview';
import { useToast } from '@/hooks/useToast';
import type {
  AiPerformanceReportInput,
  CreateCycleInput,
  CycleTrackingSnapshot,
  FinalReportExportFormat,
  PublishFinalReviewInput,
  ResolveDeadlineInput,
  ReviewCycle,
  ReviewEvidenceTask,
  SaveManagerDraftInput,
  SendCycleReminderPayload,
  UpdateTaskWeightInput,
  UpsertReviewReportInput,
} from '@/types';

export function usePerformanceCycles(userId: number, projectId: number, enabled = true) {
  return useQuery({
    queryKey: queryKeys.performanceCycles(projectId),
    queryFn: () => api.performanceReview.listPerformanceCycles(userId, projectId),
    enabled: enabled && userId > 0 && projectId > 0,
  });
}

export function useCycleTracking(userId: number, projectId: number, cycleId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.performanceTracking(projectId, cycleId ?? ''),
    queryFn: () => api.performanceReview.getPerformanceCycleTracking(userId, projectId, cycleId!),
    enabled: enabled && userId > 0 && projectId > 0 && Boolean(cycleId),
  });
}

export function useProjectMembersForCycle(userId: number, projectId: number, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.projectMembers, userId, projectId],
    queryFn: () => listPerformanceReviewMembers(userId, projectId),
    enabled: enabled && userId > 0 && projectId > 0,
  });
}

export function useProjectTasksForCycle(userId: number, projectId: number, enabled = true) {
  return useQuery({
    queryKey: queryKeys.projectTasks(userId, projectId),
    queryFn: () => listPerformanceReviewTasks(userId, projectId),
    enabled: enabled && userId > 0 && projectId > 0,
  });
}

export function usePerformanceReviewMutations(userId: number, projectId: number, cycleId: string | null) {
  const qc = useQueryClient();
  const showToast = useToast();

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.performanceCycles(projectId) });
    if (cycleId) {
      void qc.invalidateQueries({ queryKey: queryKeys.performanceTracking(projectId, cycleId) });
    }
  };

  const syncCycleCache = (targetCycleId: string, updatedCycle?: ReviewCycle) => {
    if (!updatedCycle?.id) return;
    qc.setQueryData<CycleTrackingSnapshot>(
      queryKeys.performanceTracking(projectId, targetCycleId),
      (data) => (data ? { ...data, cycle: updatedCycle } : data),
    );
    qc.setQueryData<ReviewCycle[]>(
      queryKeys.performanceCycles(projectId),
      (list) => list?.map((item) => (item.id === updatedCycle.id ? updatedCycle : item)),
    );
  };

  const createCycle = useMutation({
    mutationFn: (input: CreateCycleInput) =>
      api.performanceReview.createPerformanceCycle(userId, projectId, input),
    onSuccess: () => {
      showToast('Review cycle launched successfully!', 'success');
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message || 'Failed to launch review cycle.', 'warn'),
  });

  const deleteCycle = useMutation({
    mutationFn: (targetCycleId: string) =>
      api.performanceReview.deletePerformanceCycle(userId, projectId, targetCycleId),
    onSuccess: (_res, targetCycleId) => {
      showToast('Review cycle deleted.', 'info');
      void qc.invalidateQueries({ queryKey: queryKeys.performanceCycles(projectId) });
      void qc.removeQueries({ queryKey: queryKeys.performanceTracking(projectId, targetCycleId) });
    },
    onError: (err: Error) => showToast(err.message || 'Failed to delete review cycle.', 'warn'),
  });

  const resolveDeadline = useMutation({
    mutationFn: (args: { targetCycleId: string; input: ResolveDeadlineInput }) =>
      api.performanceReview.resolvePerformanceCycleDeadline(
        userId,
        projectId,
        args.targetCycleId,
        args.input,
      ),
    onSuccess: (updatedCycle, vars) => {
      syncCycleCache(vars.targetCycleId, updatedCycle);
      showToast('Cycle deadline updated.', 'success');
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message || 'Failed to update deadline.', 'warn'),
  });

  const skipPending = useMutation({
    mutationFn: (args: { targetCycleId: string; reviewerIds: string[] }) =>
      api.performanceReview.skipPendingPerformanceReviewers(
        userId,
        projectId,
        args.targetCycleId,
        args.reviewerIds,
      ),
    onSuccess: (updatedCycle, vars) => {
      syncCycleCache(vars.targetCycleId, updatedCycle);
      showToast('Pending reviewers skipped. Proceeding to Manager calibration.', 'info');
      invalidateAll();
    },
    onError: (err: Error) =>
      showToast(err.message || 'Failed to skip pending reviewers.', 'warn'),
  });

  const sendReminder = useMutation({
    mutationFn: (payload: SendCycleReminderPayload) =>
      api.performanceReview.sendPerformanceReviewReminder(userId, payload),
    onSuccess: (res) => {
      showToast(
        `Reminder sent to ${res.sentCount} pending reviewer${res.sentCount === 1 ? '' : 's'}.`,
        'info',
      );
    },
    onError: (err: Error) => showToast(err.message || 'Failed to send reminder.', 'warn'),
  });

  const weightMutationKey = ['performance-review', 'update-weight', projectId, cycleId] as const;

  const updateWeight = useMutation({
    mutationKey: weightMutationKey,
    mutationFn: (args: { revieweeId: string; input: UpdateTaskWeightInput }) =>
      api.performanceReview.updateReviewTaskWeight(userId, projectId, cycleId!, args.revieweeId, args.input),
    onMutate: async ({ revieweeId, input }) => {
      if (!cycleId) return {};
      const key = queryKeys.performanceTracking(projectId, cycleId);
      await qc.cancelQueries({ queryKey: key });

      const field = input.role === 'self' ? 'selfWeight' : 'managerWeight';
      const reviewedField = input.role === 'self' ? 'selfWeightReviewed' : 'managerWeightReviewed';
      const snapshot = qc.getQueryData<CycleTrackingSnapshot>(key);
      const existingTask =
        snapshot?.memberAssignments
          .find((a) => a.id === revieweeId)
          ?.tasks.find((t) => t.id === input.taskId) ??
        snapshot?.reviewees
          .find((r) => r.id === revieweeId)
          ?.tasks.find((t) => t.id === input.taskId);

      const prevWeight = existingTask?.[field];
      const prevReviewed = existingTask?.[reviewedField];

      const apply = <T extends { id: string; tasks: ReviewEvidenceTask[] }>(person: T) =>
        person.id !== revieweeId
          ? person
          : {
              ...person,
              tasks: person.tasks.map((task) =>
                task.id === input.taskId
                  ? { ...task, [field]: input.weight, [reviewedField]: true }
                  : task,
              ),
            };

      qc.setQueryData<CycleTrackingSnapshot>(
        key,
        (data) =>
          data && {
            ...data,
            memberAssignments: data.memberAssignments.map(apply),
            reviewees: data.reviewees.map(apply),
          },
      );

      return { prevWeight, prevReviewed };
    },
    onError: (err: Error, { revieweeId, input }, context) => {
      if (cycleId && context?.prevWeight !== undefined) {
        const key = queryKeys.performanceTracking(projectId, cycleId);
        const field = input.role === 'self' ? 'selfWeight' : 'managerWeight';
        const reviewedField = input.role === 'self' ? 'selfWeightReviewed' : 'managerWeightReviewed';
        const rollback = <T extends { id: string; tasks: ReviewEvidenceTask[] }>(person: T) =>
          person.id !== revieweeId
            ? person
            : {
                ...person,
                tasks: person.tasks.map((task) =>
                  task.id === input.taskId
                    ? {
                        ...task,
                        [field]: context.prevWeight!,
                        [reviewedField]: context.prevReviewed,
                      }
                    : task,
                ),
              };
        qc.setQueryData<CycleTrackingSnapshot>(
          key,
          (data) =>
            data && {
              ...data,
              memberAssignments: data.memberAssignments.map(rollback),
              reviewees: data.reviewees.map(rollback),
            },
        );
      }
      showToast(err.message || 'Failed to update task weight.', 'warn');
    },
    onSettled: () => {
      if (cycleId && qc.isMutating({ mutationKey: weightMutationKey }) <= 1) {
        void qc.invalidateQueries({ queryKey: queryKeys.performanceTracking(projectId, cycleId) });
      }
    },
  });

  const upsertReport = useMutation({
    mutationFn: (input: UpsertReviewReportInput) =>
      api.performanceReview.upsertPerformanceReviewReport(userId, projectId, cycleId!, input),
    onSuccess: (_, vars) => {
      if (cycleId) {
        const isSelf = vars.kind === 'self';
        qc.setQueryData<CycleTrackingSnapshot>(
          queryKeys.performanceTracking(projectId, cycleId),
          (data) =>
            data && {
              ...data,
              memberAssignments: data.memberAssignments.map((item) =>
                item.id === vars.targetUserId && item.isSelf === isSelf
                  ? {
                      ...item,
                      draftMarkdown: vars.markdown,
                      submitted: vars.submit ? true : item.submitted,
                    }
                  : item,
              ),
            },
        );
      }
      if (vars.submit) {
        showToast('Review submitted successfully!', 'success');
      }
      invalidateAll();
    },
    onError: (err: Error) => {
      showToast(err.message || 'Failed to save review report.', 'warn');
      if (err instanceof ApiError && err.status === 409) invalidateAll();
    },
  });

  const saveManagerDraft = useMutation({
    mutationFn: (args: { revieweeId: string; input: SaveManagerDraftInput }) =>
      api.performanceReview.saveManagerReviewDraft(userId, projectId, cycleId!, args.revieweeId, args.input),
    onSuccess: () => {
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message || 'Failed to save draft.', 'warn'),
  });

  const publishFinal = useMutation({
    mutationFn: (args: { revieweeId: string; input: PublishFinalReviewInput }) =>
      api.performanceReview.publishFinalPerformanceReview(
        userId,
        projectId,
        cycleId!,
        args.revieweeId,
        args.input,
      ),
    onSuccess: (_, vars) => {
      if (cycleId) {
        qc.setQueryData<CycleTrackingSnapshot>(
          queryKeys.performanceTracking(projectId, cycleId),
          (data) =>
            data && {
              ...data,
              reviewees: data.reviewees.map((r) =>
                r.id === vars.revieweeId
                  ? {
                      ...r,
                      isCalibrated: true,
                      finalRating: vars.input.rating,
                      managerReportMarkdown: vars.input.markdown,
                    }
                  : r,
              ),
            },
        );
      }
      showToast('Member review finalized!', 'success');
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message || 'Failed to publish evaluation.', 'warn'),
  });

  const completeCycle = useMutation({
    mutationFn: (targetCycleId: string) =>
      api.performanceReview.completePerformanceCycle(userId, projectId, targetCycleId),
    onSuccess: (updatedCycle, targetCycleId) => {
      syncCycleCache(targetCycleId, updatedCycle);
      showToast('Review cycle finalized and completed!', 'success');
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message || 'Failed to finalize cycle.', 'warn'),
  });

  const generateAiReport = useMutation({
    mutationFn: (input: AiPerformanceReportInput) =>
      api.performanceReview.generateAiPerformanceReport(userId, projectId, cycleId!, input),
    onError: (err: Error) => {
      if (err instanceof ApiError && err.status === 422) {
        return;
      }
      showToast(err.message || 'AI generation failed.', 'warn');
      if (err instanceof ApiError && err.status === 409) invalidateAll();
    },
  });

  const exportReport = useMutation({
    mutationFn: async (args: { revieweeId: string; format: FinalReportExportFormat }) => {
      const blob = await api.performanceReview.exportFinalPerformanceReport(
        userId,
        projectId,
        cycleId!,
        args.revieweeId,
        args.format,
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `performance-report-${args.revieweeId}.${args.format === 'markdown' ? 'md' : args.format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },
    onError: (err: Error) => showToast(err.message || 'Failed to export report.', 'warn'),
  });

  return {
    createCycle,
    deleteCycle,
    resolveDeadline,
    skipPending,
    sendReminder,
    updateWeight,
    upsertReport,
    saveManagerDraft,
    publishFinal,
    completeCycle,
    generateAiReport,
    exportReport,
  };
}
