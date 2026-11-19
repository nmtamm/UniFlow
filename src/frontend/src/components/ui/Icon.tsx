import type { LucideProps } from 'lucide-react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bell,
  Calendar,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDashed,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Info,
  KeyRound,
  Layers,
  SlidersHorizontal,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react';

import giraffeImg from '@/assets/cute-giraffe-business-wearing-tie.png';
import planningListImg from '@/assets/planning-list.png';

function ClayDocSummaryIcon({ size = 14, className, ...rest }: LucideProps) {
  return (
    <img
      src={giraffeImg}
      alt="AI Conversation Summary"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'inline-block',
        verticalAlign: 'middle',
      }}
      {...(rest as React.ImgHTMLAttributes<HTMLImageElement>)}
    />
  );
}

function PlanningListIcon({ size = 14, className, ...rest }: LucideProps) {
  return (
    <img
      src={planningListImg}
      alt="Extract new tasks"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        display: 'inline-block',
        verticalAlign: 'middle',
      }}
      {...(rest as React.ImgHTMLAttributes<HTMLImageElement>)}
    />
  );
}

const ICON_MAP = {
  calendar: Calendar,
  calendarRange: CalendarRange,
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
  chevronUp: ChevronUp,
  info: Info,
  alert: AlertCircle,
  alertTriangle: AlertTriangle,
  loader: Loader2,
  menu: Menu,
  close: X,
  check: Check,
  checkCircle2: CheckCircle2,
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
  link: Link2,
  externalLink: ExternalLink,
  arrowUpRight: ArrowUpRight,
  clock: Clock,
  sliders: SlidersHorizontal,
  shieldAlert: ShieldAlert,
  trash: Trash2,
  eyeOff: EyeOff,
  copy: Copy,
  key: KeyRound,
  shieldCheck: ShieldCheck,
  user: UserRound,
  users: Users,
  server: Server,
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
