import type { LucideProps } from 'lucide-react';
import {
  ArrowRight,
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
  ChevronsLeft,
  ChevronsRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Feather,
  FileText,
  FileUp,
  FilePenLine,
  Info,
  KeyRound,
  Layers,
  LayoutGrid,
  Lightbulb,
  Link2,
  LoaderCircle,
  Lock,
  LockOpen,
  LogIn,
  LogOut,
  Maximize2,
  Menu,
  MessageSquare,
  MessageSquareReply,
  Paperclip,
  Pencil,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Rocket,
  RotateCcw,
  Search,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  Star,
  Summary,
  Tag,
  Target,
  Trash,
  TriangleAlert,
  Undo2,
  UserCheck,
  UserRound,
  Users,
  Wand2,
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
  alert: CircleAlert,
  alertTriangle: TriangleAlert,
  arrowRight: ArrowRight,
  arrowUpRight: ArrowUpRight,
  bell: Bell,
  calendar: Calendar,
  calendarRange: CalendarRange,
  chart: ChartColumn,
  chat: MessageSquare,
  check: Check,
  checkCircle2: CircleCheck,
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  chevronUp: ChevronUp,
  circleDashed: CircleDashed,
  clayDocSummary: ClayDocSummaryIcon,
  clock: Clock,
  close: X,
  chevronsLeft: ChevronsLeft,
  chevronsRight: ChevronsRight,
  search: Search,
  copy: Copy,
  eye: Eye,
  edit: Pencil,
  externalLink: ExternalLink,
  eyeOff: EyeOff,
  feather: Feather,
  download: Download,
  fileText: FileText,
  fileUp: FileUp,
  grid: LayoutGrid,
  info: Info,
  key: KeyRound,
  layers: Layers,
  lightbulb: Lightbulb,
  link: Link2,
  loader: LoaderCircle,
  lock: Lock,
  login: LogIn,
  logout: LogOut,
  maximize: Maximize2,
  menu: Menu,
  paperclip: Paperclip,
  planningList: PlanningListIcon,
  play: Play,
  plus: Plus,
  redo: Redo2,
  refresh: RefreshCw,
  reply: MessageSquareReply,
  review: SquarePen,
  rocket: Rocket,
  rotateCcw: RotateCcw,
  send: Send,
  server: Server,
  shieldAlert: ShieldAlert,
  shieldCheck: ShieldCheck,
  sliders: SlidersHorizontal,
  sparkles: Sparkles,
  star: Star,
  summary: Summary,
  tag: Tag,
  target: Target,
  trash: Trash,
  undo: Undo2,
  unlock: LockOpen,
  update: FilePenLine,
  user: UserRound,
  userCheck: UserCheck,
  users: Users,
  wand: Wand2,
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
