import type { Task } from './task';

export type CheckInResponse = 'working' | 'blocked' | 'snooze';

export interface PendingCheckIn {
    task: Task;
    memberId: number;
    assignedAgo: string;
    dueLabel: string;
}
