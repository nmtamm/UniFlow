import { Avatar } from '@/components/ui';

export interface RevieweeAvatarInfo {
  name: string;
  initials: string;
  avatarColor: string;
}

interface RevieweeMetricsHeaderProps {
  member: RevieweeAvatarInfo;
  completion: string;
  onTime: string;
  points: number;
  pointsLabel: string;
}

export function RevieweeMetricsHeader({
  member,
  completion,
  onTime,
  points,
  pointsLabel,
}: RevieweeMetricsHeaderProps) {
  return (
    <div className="pr-card-header">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <Avatar member={member} size="lg" />
        <div>
          <h3 className="pr-card-title">{member.name}</h3>
        </div>
      </div>
      <div className="kpi-grid compact">
        <div className="kpi-card">
          <div className="kpi-value">{completion}</div>
          <div className="kpi-label">Completion</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value">{onTime}</div>
          <div className="kpi-label">On-Time</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value">{points} pts</div>
          <div className="kpi-label">{pointsLabel}</div>
        </div>
      </div>
    </div>
  );
}
