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
