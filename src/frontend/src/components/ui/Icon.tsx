import type { LucideProps } from 'lucide-react';
import {
  ArrowUpRight,
  Bell,
  Calendar,
  CalendarRange,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FileUp,
  Info,
  KeyRound,
  Layers,
  Tag,
  LayoutGrid,
  Link2,
  LoaderCircle,
  Lock,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquareReply,
  Paperclip,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash,
  TriangleAlert,
  UserCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react';

function ClayDocSummaryIcon({ size = 14, className, ...rest }: LucideProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

function PlanningListIcon({ size = 14, className, ...rest }: LucideProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <rect width="8" height="4" x="8" y="2" rx="1" />
      <path d="m9 14 2 2 4-4" />
    </svg>
  );
}

const ICON_MAP = {
  calendar: Calendar,
  calendarRange: CalendarRange,
  star: Star,
  grid: LayoutGrid,
  chart: ChartColumn,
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
  chevronUp: ChevronUp,
  info: Info,
  alert: CircleAlert,
  alertTriangle: TriangleAlert,
  loader: LoaderCircle,
  menu: Menu,
  close: X,
  check: Check,
  checkCircle2: CircleCheck,
  circleDashed: CircleDashed,
  eye: Eye,
  edit: Pencil,
  lock: Lock,
  play: Play,
  rotateCcw: RotateCcw,
  clayDocSummary: ClayDocSummaryIcon,
  planningList: PlanningListIcon,
  sparkles: Sparkles,
  fileText: FileText,
  layers: Layers,
  tag: Tag,
  link: Link2,
  paperclip: Paperclip,
  fileUp: FileUp,
  externalLink: ExternalLink,
  arrowUpRight: ArrowUpRight,
  clock: Clock,
  sliders: SlidersHorizontal,
  shieldAlert: ShieldAlert,
  trash: Trash,
  eyeOff: EyeOff,
  copy: Copy,
  download: Download,
  key: KeyRound,
  shieldCheck: ShieldCheck,
  user: UserRound,
  users: Users,
  server: Server,
  reply: MessageSquareReply,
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
