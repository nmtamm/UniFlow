export interface SocialAccount {
    id: string;
    name?: string;
    roles?: string[];
}

export interface Server {
    id: string;
    name?: string;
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