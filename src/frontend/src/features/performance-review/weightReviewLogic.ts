import type { ReviewEvidenceTask } from '@/types';

type Role = 'manager' | 'self' | 'peer' | 'final';

export function reviewed(t: ReviewEvidenceTask, role: Role) {
  return role === 'manager' || role === 'final' ? t.managerWeightReviewed : t.selfWeightReviewed;
}
export function weightProgress(tasks: ReviewEvidenceTask[], role: Role) {
  const eligible = tasks.filter((t) => t.status !== 'Pending');
  const checked = eligible.filter((t) => reviewed(t, role));
  return {
    total: eligible.length,
    checked: checked.length,
    missing: eligible.length - checked.length,
  };
}
