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
  SaveManagerDraftInput,
  SendCycleReminderPayload,
  UpdateTaskWeightInput,
  UpsertReviewReportInput,
} from '@/types';

export function usePerformanceCycles(userId: number, projectId: number, enabled = true) {
  return useQuery({
    queryKey: queryKeys.performanceCycles(projectId),
    queryFn: () => api.performanceReview.listPerformanceCycles(userId, projectId),
    enabled: enabled && projectId > 0,
  });
}

export function useCycleTracking(userId: number, projectId: number, cycleId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.performanceTracking(projectId, cycleId ?? ''),
    queryFn: () => api.performanceReview.getPerformanceCycleTracking(userId, projectId, cycleId!),
    enabled: enabled && projectId > 0 && Boolean(cycleId),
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
    onSuccess: () => {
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
    onSuccess: () => {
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

  const updateWeight = useMutation({
    mutationFn: (args: { revieweeId: string; input: UpdateTaskWeightInput }) =>
      api.performanceReview.updateReviewTaskWeight(userId, projectId, cycleId!, args.revieweeId, args.input),
    onMutate: async (args) => {
      if (!cycleId) return {};
      const trackingKey = queryKeys.performanceTracking(projectId, cycleId);
      await qc.cancelQueries({ queryKey: trackingKey });
      const previous = qc.getQueryData<CycleTrackingSnapshot>(trackingKey);
      const field = args.input.role === 'self' ? 'selfWeight' : 'managerWeight';

      if (previous) {
        qc.setQueryData<CycleTrackingSnapshot>(trackingKey, {
          ...previous,
          memberAssignments: previous.memberAssignments.map((assignment) =>
            assignment.id === args.revieweeId
              ? {
                ...assignment,
                tasks: assignment.tasks.map((task) =>
                  task.id === args.input.taskId
                    ? { ...task, [field]: args.input.weight }
                    : task,
                ),
              }
              : assignment,
          ),
          reviewees: previous.reviewees.map((reviewee) =>
            reviewee.id === args.revieweeId
              ? {
                ...reviewee,
                tasks: reviewee.tasks.map((task) =>
                  task.id === args.input.taskId
                    ? { ...task, [field]: args.input.weight }
                    : task,
                ),
              }
              : reviewee,
          ),
        });
      }

      return { previous };
    },
    onError: (err: Error, _args, context) => {
      if (cycleId && context?.previous) {
        qc.setQueryData(queryKeys.performanceTracking(projectId, cycleId), context.previous);
      }
      showToast(err.message || 'Failed to update task weight.', 'warn');
    },
    onSettled: () => {
      if (cycleId) {
        void qc.invalidateQueries({ queryKey: queryKeys.performanceTracking(projectId, cycleId) });
      }
    },
  });

  const upsertReport = useMutation({
    mutationFn: (input: UpsertReviewReportInput) =>
      api.performanceReview.upsertPerformanceReviewReport(userId, projectId, cycleId!, input),
    onSuccess: (_, vars) => {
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
    onSuccess: () => {
      showToast('Member review finalized!', 'success');
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message || 'Failed to publish evaluation.', 'warn'),
  });

  const completeCycle = useMutation({
    mutationFn: (targetCycleId: string) =>
      api.performanceReview.completePerformanceCycle(userId, projectId, targetCycleId),
    onSuccess: () => {
      showToast('Review cycle finalized and completed!', 'success');
      invalidateAll();
    },
    onError: (err: Error) => showToast(err.message || 'Failed to finalize cycle.', 'warn'),
  });

  const generateAiReport = useMutation({
    mutationFn: (input: AiPerformanceReportInput) =>
      api.performanceReview.generateAiPerformanceReport(userId, projectId, cycleId!, input),
    onError: (err: Error) => {
      showToast(err.message || 'AI generation failed.', 'warn');
      if (err instanceof ApiError && err.status === 409) invalidateAll();
    },
  });

  const exportReport = useMutation({
    mutationFn: async (args: { revieweeId: string; format: FinalReportExportFormat }) => {
      if (args.format === 'pdf') {
        window.print();
        return;
      }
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
