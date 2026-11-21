export type ReportModule = 'velocity' | 'rework' | 'workload' | 'risk' | 'digest' | 'salary';

export type ExportFormat = 'md' | 'csv' | 'tex';

export interface ReportSnapshot {
    id: number;
    title: string;
    meta: string;
    format: ExportFormat;
}

export interface SalaryProfile {
    memberId: number;
    role: string;
    tier: string;
    baseIncrease: number;
    competencies: string;
    justification: string;
}