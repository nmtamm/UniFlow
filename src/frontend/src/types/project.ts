export type Role = 'manager' | 'member';



export type ProjectId = number;

/** The active workspace view: one project, every project at once, or only project invitations. */
export type ProjectScope = ProjectId | 'ALL' | 'INVITATIONS';

export type Tone = 'klein' | 'purple' | 'green' | 'amber' | 'red' | 'ink' | 'ghost' | 'success';

export interface SocialAccount {
    id: string;
    name?: string;
    roles?: string[];
}

export interface Server {
    id: string;
    name?: string;
    icon?: string | null;
}

export interface ProjectMember {
    user_name: string;
    messaging_account_id: string;
    role: number;
}

export interface BackendRole {
    id: number;
    name: string;
}

export type Platform = 'Discord' | 'Telegram';

export interface Project {
    id: number;
    name: string;
    /** Short label used in the unified calendar, e.g. "CS300". */
    shortName: string;
    platform: Platform;
    channel: string;
    description: string;
    /** Task purposes defined for the project (UC 2.3); used for board grouping. */
    purposes: string[];
    tone: Tone;
}

export interface Member {
    id: number;
    name: string;
    fullName: string;
    initials: string;
    avatarColor: string;
    role?: string;
    tasksCount?: number;
}

export interface Session {
    member: Member;
    token?: string;
    role: Role;
}

export interface DetectedParticipant {
    member: Member;
    detectedNote: string;
    suggestedRole: Role;
}

export interface CrawlRequest {
    platform: Platform;
    name: string;
    channel: string;
    window: '7d' | '24h' | 'all';
}

export interface CrawlResult {
    messageCount: number;
    channel: string;
    participants: DetectedParticipant[];
}

export interface SprintOrderResult {
    mode: 'initial' | 'incremental' | 'nothing_to_assign';
    sprint: string | null;
    assignedCount: number;
}

export interface SprintState {
    initialized: boolean;
}
