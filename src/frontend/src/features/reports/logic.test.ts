import { describe, expect, it } from 'vitest';
import { db } from '@/services/mock';
import { buildReportExport, computeSalaryReview } from './logic';

describe('computeSalaryReview', () => {
  it('counts only project tasks from the included projects', () => {
    const rows = computeSalaryReview(db.tasks, db.members, db.salaryProfiles, ['AI_Research_Lab']);
    const anh = rows.find((r) => r.member.id === 'u_anh')!;
    expect(anh.tasks.map((t) => t.id)).toEqual(['TASK-202']);
    // Members without tasks in scope get a reduced recommendation (base 12 - 3).
    const phat = rows.find((r) => r.member.id === 'u_phat')!;
    expect(phat.tasks).toHaveLength(0);
    expect(phat.recommendedIncrease).toBe(9);
  });

  it('computes the rework rate from rework child tasks', () => {
    const rows = computeSalaryReview(db.tasks, db.members, db.salaryProfiles, ['CS300_Project']);
    const phat = rows.find((r) => r.member.id === 'u_phat')!;
    expect(phat.rework).toBe(1);
    expect(phat.reworkRate).toBe(50);
  });
});

describe('buildReportExport', () => {
  const member = db.members.find((m) => m.id === 'u_anh')!;
  const base = {
    module: 'velocity' as const,
    member,
    projectName: 'CS300_Project',
    projectId: 'CS300_Project',
    tasks: db.tasks,
    salaryRows: [],
    includedProjects: ['CS300_Project'],
  };

  it('limits a member’s export to their own tasks', () => {
    const file = buildReportExport({ ...base, role: 'member', format: 'csv' });
    expect(file.fileName).toBe('UniFlow_CS300_Project_Tuan_Anh_Report.csv');
    expect(file.content).toContain('TASK-104');
    expect(file.content).not.toContain('TASK-106');
  });

  it('summarises the whole project for a manager', () => {
    const file = buildReportExport({ ...base, role: 'manager', format: 'md' });
    expect(file.content).toContain('Total project tasks: 11');
    expect(file.content).toContain('Active rework chains: 1');
  });

  it('escapes LaTeX special characters', () => {
    const file = buildReportExport({ ...base, role: 'manager', format: 'tex' });
    expect(file.content).toContain('\\&');
    expect(file.content).not.toMatch(/[^\\]& Qwen/);
  });
});
