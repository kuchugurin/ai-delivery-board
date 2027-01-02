// CtbIcon - CANDIDATE primitive (canonical icon boundary).
//
// The ONLY place allowed to import `lucide-react`. Product code and other Design
// System code must use CtbIcon, never import lucide-react directly. An explicit
// icon-name allowlist keeps the surface bounded.

import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  ChevronsRight,
  ChevronsDownUp,
  ChevronsUpDown,
  X,
  Search,
  Plus,
  Minus,
  Calendar,
  Sun,
  Moon,
  Circle,
  Info,
  CircleHelp,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Pencil,
  Trash2,
  Archive,
  Maximize2,
  Minimize2,
  Scan,
  LoaderCircle,
  Inbox,
  Upload,
  ArrowUpDown,
  Link2,
  ExternalLink,
  Link2Off,
  Layers,
  List,
  FilePlus2,
  Network,
  Briefcase,
  LayoutGrid,
  BookOpen,
  ScrollText,
  Map,
  AppWindow,
  Radar,
  SquareKanban,
  Wallet,
  MessagesSquare,
  Compass,
  Presentation,
  Database,
  Component,
  ClipboardList,
  CircleDot,
  RotateCcw,
  Undo2,
  Route,
  ShieldCheck,
  Filter,
  FileText,
  User,
  Users,
  TrendingUp,
  Crosshair,
  Eye,
  EyeOff,
  PanelLeft,
  PanelRight,
  Percent,
  Signal,
  Coins,
  DoorOpen,
  ChartScatter,
  ListTree,
  ConciergeBell,
  Handshake,
  Receipt,
  Download,
  Printer,
  GripVertical,
  Settings,
  Folder,
  Copy,
  Lock,
  ListChecks,
  Ellipsis,
  SlidersHorizontal,
  Palette,
  CloudUpload,
  Pin,
  Pause,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import styles from './CtbIcon.module.css';

const ICONS = {
  check: Check,
  'chevron-down': ChevronDown,
  'chevron-right': ChevronRight,
  'chevron-left': ChevronLeft,
  'chevron-up': ChevronUp,
  'chevrons-right': ChevronsRight,
  /** FOLD ALL THE GROUPS AT ONCE, and bring back what was in them. One group is folded by its own chevron. */
  'fold-all': ChevronsDownUp,
  'unfold-all': ChevronsUpDown,
  close: X,
  search: Search,
  plus: Plus,
  minus: Minus,
  calendar: Calendar,
  sun: Sun,
  moon: Moon,
  circle: Circle,
  info: Info,
  /** Help: "what is shown here". Explains a whole surface; a single field is explained by "(i)". */
  help: CircleHelp,
  'alert-triangle': AlertTriangle,
  'alert-circle': AlertCircle,
  'check-circle': CheckCircle2,
  edit: Pencil,
  delete: Trash2,
  /** Take a record OUT of the working set while keeping it and its history. Not a deletion. */
  archive: Archive,
  fullscreen: Maximize2,
  /**
   * COLLAPSE WHAT WAS EXPANDED - the pair of `fullscreen`. Expanding and collapsing are one action in two directions,
   * and the glyph shows it: arrows out - arrows in.
   */
  minimize: Minimize2,
  /**
   * FIT THE CONTENT INTO THE VISIBLE CANVAS AREA. Not the fullscreen glyph: the two actions can be close to each other
   * on the screen. Corner brackets are the common sign for "fit to frame".
   */
  fit: Scan,
  spinner: LoaderCircle,
  inbox: Inbox,
  /** Data ingest (CSV / paste-from-spreadsheet). Distinct from `inbox`, which means archive/intake. */
  upload: Upload,
  /**
   * BRING A FILE THAT CREATES RECORDS. The third glyph of the file set; the difference is in the CONSEQUENCE, not in
   * the direction:
   * · `download` - take data away as a file;
   * · `upload` - bring back your own export: updates its records and creates none;
   * · `file-plus` - bring a foreign file that creates new records.
   * Not `inbox`, which also means "empty here".
   */
  'file-plus': FilePlus2,

  /** TAKE AWAY AS A FILE. The pair of `upload`. */
  download: Download,
  /**
   * PRINT - also "Save as PDF" in the browser dialog. Printing and exporting a file are DIFFERENT actions, and one
   * icon would mix them up.
   */
  printer: Printer,
  sort: ArrowUpDown,
  link: Link2,
  /**
   * OPEN A PAGE IN A NEW TAB. `link` means a relation between records; this one leaves for a page while the current
   * one stays in place.
   */
  'external-link': ExternalLink,
  unlink: Link2Off,
  layers: Layers,
  /** The menu of a record: what can be done with it. */
  more: Ellipsis,
  /** How the surface is drawn: grouping, colours. Not `filter`: nothing is hidden by it. */
  view: SlidersHorizontal,
  /** What the colours of the records mean, and their switch. */
  palette: Palette,
  /** Send commits to the remote repository. Not `upload`: that one brings a file in. */
  push: CloudUpload,
  /**
   * FLAT LIST - "no grouping". Not a cross: `close` means "close" or "cancel" everywhere else, and the absence of a
   * grouping is a plain list, not closing something.
   */
  list: List,
  /**
   * AN ORG UNIT AS A NODE OF THE STRUCTURE, for filtering by a branch. The stack (`layers`) means grouping rows into
   * blocks; in one toolbar the two must be told apart without hovering.
   */
  'org-chart': Network,
  /**
   * A POSITION - a place of work, not a person. `user` instead of `users` would not separate them: at 16px one head
   * and two heads read as the same picture.
   */
  briefcase: Briefcase,

  /* ═══ SECTION ICONS - A SEPARATE LAYER OF THE VOCABULARY ═══
     A section is a SUBJECT, not an action, and has its own glyph. A section glyph is NOT TAKEN from the action
     vocabulary and is NOT GIVEN to it, so a section and an action can never share one icon.
     THE NAME DESCRIBES THE SHAPE, NOT THE PRODUCT: `scroll`, `board`. The design system knows nothing about product
     sections. */
  /** A grid of cards - a catalogue. */
  grid: LayoutGrid,
  /** An open book - something to read, not to work in. */
  book: BookOpen,
  /** A scroll - a charter or granted powers. Not a shield: that one means "control". */
  scroll: ScrollText,
  /** A map. */
  map: Map,
  /** An application window - a catalogue of systems. */
  'app-window': AppWindow,
  /** A radar. Not a target: that one is a separate glyph. */
  radar: Radar,
  /** A board with columns. */
  board: SquareKanban,
  /** A wallet - planned money. `coins` is for showing or hiding amounts. */
  wallet: Wallet,
  /** Lines of a conversation. */
  messages: MessagesSquare,
  /** A database of records. The stack (`layers`) stays for layers and grouping. */
  database: Database,
  /** A building block that surfaces are assembled from. */
  component: Component,
  /** A clipboard with a list of records - a journal. */
  clipboard: ClipboardList,
  /** A compass - where I am on the way. */
  compass: Compass,
  /** A presentation - one page to talk through. */
  presentation: Presentation,
  /* More section glyphs; none of them is taken from the action vocabulary. */
  /** An open door - a decision to enter. */
  door: DoorOpen,
  /** Points on axes - a map where every item is a point. */
  scatter: ChartScatter,
  /** A tree of levels - hierarchy. */
  tree: ListTree,
  /** A service bell - a service that is provided. */
  bell: ConciergeBell,
  /** A handshake - an agreement between parties. */
  handshake: Handshake,
  /** A receipt - costs assigned to what was paid for. */
  receipt: Receipt,

  /** RECORD STATE AS A GROUPING. The empty circle (`circle`) stays for an unconfirmed record. */
  'circle-dot': CircleDot,
  reset: RotateCcw,
  undo: Undo2,
  route: Route,
  shield: ShieldCheck,
  filter: Filter,
  'file-text': FileText,
  user: User,
  users: Users,
  'trending-up': TrendingUp,
  /** A share of a value: a rate or a coefficient. Not `trending-up`, which means growth. */
  percent: Percent,
  /** A LEVEL: any grouping by grade - rising bars. */
  levels: Signal,
  /**
   * MONEY AS SOMETHING SHOWN: hide or show amounts on a surface. `percent` means a share and `trending-up` means
   * growth.
   */
  coins: Coins,
  focus: Crosshair,
  /* SHOW / HIDE A LAYER OF OBJECTS. Not `filter` (it selects data): this is about the VISIBILITY of what is already on
     the canvas. */
  eye: Eye,
  'eye-off': EyeOff,
  /** Canonical docked-panel glyphs: a rectangle with a divided left / right section. The single canonical way
   *  to represent the left navigation and the right contextual panel - never a chevron or an arrow. */
  'panel-left': PanelLeft,
  'panel-right': PanelRight,
  /**
   * WHAT A WINDOW IS DRAGGED BY. The grip must be VISIBLE, otherwise the window looks fixed. Neither `sort` (row
   * order) nor `route` means this.
   */
  grip: GripVertical,
  /**
   * WORKPLACE SETTINGS - a gear. Neither `sun`/`moon` (switching the theme, not configuring it) nor `edit` (editing a
   * record) means this.
   */
  settings: Settings,
  /** Kanban: the card's documents folder docs/pdlc/<id>/ in the project. */
  folder: Folder,
  /** Kanban: copy a path to the clipboard. */
  copy: Copy,
  /** Kanban: the stage is closed by a rule (no acceptance criteria, WIP limit reached). */
  lock: Lock,
  /** Kanban: the card's acceptance criteria - the count of checked ones. */
  'list-checks': ListChecks,
  /** A date somebody counts on: it does not move by itself. */
  pin: Pin,
  /** The work stands still for a time and goes on afterwards. Not `lock`: no rule is in the way. */
  pause: Pause,
} satisfies Record<string, LucideIcon>;

export type CtbIconName = keyof typeof ICONS;
export const CTB_ICON_NAMES = Object.keys(ICONS) as CtbIconName[];

// Canonical stroke weight for the whole vocabulary. Lucide ships at 2 (visually loud for a dense surface); this
// quieter 1.5 makes icons read as secondary to text while staying legible down to 14px. It is an INTERNAL constant on
// purpose - no per-call override, no public stroke API, one weight everywhere. Semantic/state colour is owned by the
// parent control, never by a heavier line here.
const CTB_ICON_STROKE_WIDTH = 1.5;

export type CtbIconSize = 'sm' | 'md' | 'lg' | 'xl';
const SIZE_VAR: Record<CtbIconSize, string> = {
  sm: 'var(--size-icon-sm)',
  md: 'var(--size-icon-md)',
  lg: 'var(--size-icon-lg)',
  xl: 'var(--size-icon-xl)',
};

interface CtbIconBaseProps {
  name: CtbIconName;
  size?: CtbIconSize;
  className?: string;
}
export interface CtbIconDecorativeProps extends CtbIconBaseProps {
  decorative?: true;
  label?: never;
}
export interface CtbIconLabelledProps extends CtbIconBaseProps {
  decorative: false;
  label: string;
}
export type CtbIconProps = CtbIconDecorativeProps | CtbIconLabelledProps;

export function CtbIcon(props: CtbIconProps) {
  const { name, size = 'md', className } = props;
  const Glyph = ICONS[name];
  const decorative = props.decorative !== false;
  const dim = SIZE_VAR[size];

  // `focusable: false` on BOTH paths: an icon SVG is never a tab stop (defends the historic IE behaviour and
  // keeps the "SVG never focusable" contract universal). Decoration hides it from AT; a labelled icon is an
  // `img` with one accessible name.
  const a11y = decorative
    ? ({ 'aria-hidden': true, focusable: false } as const)
    : ({ role: 'img', 'aria-label': props.label, focusable: false } as const);

  return (
    <Glyph
      width={dim}
      height={dim}
      strokeWidth={CTB_ICON_STROKE_WIDTH}
      className={[styles.icon, className].filter(Boolean).join(' ')}
      data-ctb="icon"
      data-ctb-icon={name}
      {...a11y}
    />
  );
}
