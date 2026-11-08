import { cn } from '@/utils/cn';

export type StatTone = 'plain' | 'muted' | 'klein' | 'amber' | 'green' | 'primary-text';

interface StatTileProps {
  value: string | number;
  label: string;
  tone?: StatTone;
}

export function StatTile({ value, label, tone = 'plain' }: StatTileProps) {
  return (
    <div className={cn('stat-tile', tone !== 'plain' && `tone-${tone}`)}>
      <div className="stat-tile-value">{value}</div>
      <div className="stat-tile-label">{label}</div>
    </div>
  );
}
