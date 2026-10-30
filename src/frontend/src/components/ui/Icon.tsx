import type { LucideProps } from 'lucide-react';
import {
  AlertCircle,
  BarChart3,
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  RefreshCw,
  Star,
  UserCheck,
  X,
} from 'lucide-react';

function ClayDocSummaryIcon({ size = 14, className, ...rest }: LucideProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
      focusable="false"
      style={{ overflow: 'visible', verticalAlign: '-0.125em' }}
      {...rest}
    >
      <defs>
        {/* Document base clay gradient */}
        <linearGradient id="uniflow-clay-doc-grad" x1="4" y1="2" x2="16" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="60%" stopColor="#F1F5F9" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </linearGradient>

        {/* Debossed line gradient */}
        <linearGradient id="uniflow-clay-line-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#475569" />
          <stop offset="100%" stopColor="#64748B" />
        </linearGradient>

        {/* 3D Clay star body gradient */}
        <linearGradient id="uniflow-clay-star-grad" x1="12" y1="8" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="40%" stopColor="#4361EE" />
          <stop offset="100%" stopColor="#7C3AED" />
        </linearGradient>

        {/* Specular shine */}
        <linearGradient id="uniflow-clay-shine-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.1" />
        </linearGradient>
      </defs>

      {/* 1. Document soft drop shadow (clay bottom layer) */}
      <rect x="2.5" y="3.5" width="14" height="18" rx="3.5" fill="#94A3B8" opacity="0.35" />

      {/* 2. Document main clay tablet body */}
      <rect
        x="2.5"
        y="2"
        width="14"
        height="18"
        rx="3.5"
        fill="url(#uniflow-clay-doc-grad)"
        stroke="#E2E8F0"
        strokeWidth="0.75"
      />

      {/* 3. Document top puffy highlight */}
      <path
        d="M5.5 3.2 H13.5 C14.8 3.2 15.5 3.8 15.5 5"
        stroke="url(#uniflow-clay-shine-grad)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />

      {/* 4. Debossed summary lines with subtle bottom highlight for engraved 3D clay look */}
      <rect x="5.5" y="7" width="8" height="2" rx="1" fill="#FFFFFF" opacity="0.8" />
      <rect x="5.5" y="6.2" width="8" height="2" rx="1" fill="url(#uniflow-clay-line-grad)" />

      <rect x="5.5" y="10.8" width="8" height="2" rx="1" fill="#FFFFFF" opacity="0.8" />
      <rect x="5.5" y="10" width="8" height="2" rx="1" fill="url(#uniflow-clay-line-grad)" />

      <rect x="5.5" y="14.6" width="5" height="2" rx="1" fill="#FFFFFF" opacity="0.8" />
      <rect x="5.5" y="13.8" width="5" height="2" rx="1" fill="url(#uniflow-clay-line-grad)" />

      {/* 5. 3D Clay AI Sparkle / Star Badge */}
      <path
        d="M17 9.8 C17 13.3 14.5 15.8 11 15.8 C14.5 15.8 17 18.3 17 21.8 C17 18.3 19.5 15.8 23 15.8 C19.5 15.8 17 13.3 17 9.8 Z"
        fill="#1E1B4B"
        opacity="0.3"
      />
      <path
        d="M17 9 C17 12.5 14.5 15 11 15 C14.5 15 17 17.5 17 21 C17 17.5 19.5 15 23 15 C19.5 15 17 12.5 17 9 Z"
        fill="url(#uniflow-clay-star-grad)"
        stroke="#818CF8"
        strokeWidth="0.5"
      />
      <circle cx="16" cy="13.8" r="1.5" fill="#FFFFFF" opacity="0.85" />
      <circle cx="17.8" cy="15.8" r="0.75" fill="#FFFFFF" opacity="0.6" />
    </svg>
  );
}

const ICON_MAP = {
  calendar: Calendar,
  star: Star,
  grid: LayoutGrid,
  chart: BarChart3,
  refresh: RefreshCw,
  bell: Bell,
  userCheck: UserCheck,
  chat: MessageSquare,
  logout: LogOut,
  login: LogIn,
  plus: Plus,
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  info: Info,
  alert: AlertCircle,
  menu: Menu,
  close: X,
  check: Check,
  clayDocSummary: ClayDocSummaryIcon,
} as const satisfies Record<string, React.ComponentType<LucideProps>>;

export type IconName = keyof typeof ICON_MAP;

interface IconProps extends Omit<LucideProps, 'name'> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 14, className, ...rest }: IconProps) {
  const Component = ICON_MAP[name];
  if (!Component) return null;

  return (
    <Component
      size={size}
      className={className}
      aria-hidden="true"
      focusable="false"
      {...(name === 'star' ? { fill: 'currentColor' } : {})}
      {...rest}
    />
  );
}
