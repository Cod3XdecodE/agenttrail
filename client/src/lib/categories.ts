import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Circle,
  FilePen,
  FilePlus2,
  FileX2,
  TerminalSquare,
  User,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { CATEGORY_LABELS as CATEGORY_LABELS_FR, type EventCategory } from '../../../shared/types';
import { lang } from './i18n';
import { CATEGORY_LABELS_EN } from '../../../shared/i18n';

const CATEGORY_LABELS = lang === 'fr' ? CATEGORY_LABELS_FR : CATEGORY_LABELS_EN;

export interface CategoryStyle {
  label: string;
  icon: LucideIcon;
  color: string;
}

export const CATEGORY_STYLES: Record<EventCategory, CategoryStyle> = {
  user_message: { label: CATEGORY_LABELS.user_message, icon: User, color: '#F5F5F5' },
  assistant_message: { label: CATEGORY_LABELS.assistant_message, icon: Bot, color: '#FFB38F' },
  tool_call: { label: CATEGORY_LABELS.tool_call, icon: Wrench, color: '#B0B0B0' },
  command: { label: CATEGORY_LABELS.command, icon: TerminalSquare, color: '#FF7138' },
  file_create: { label: CATEGORY_LABELS.file_create, icon: FilePlus2, color: '#FFC24D' },
  file_edit: { label: CATEGORY_LABELS.file_edit, icon: FilePen, color: '#FF9A5C' },
  file_delete: { label: CATEGORY_LABELS.file_delete, icon: FileX2, color: '#D6453A' },
  error: { label: CATEGORY_LABELS.error, icon: AlertTriangle, color: '#FF3434' },
  success: { label: CATEGORY_LABELS.success, icon: CheckCircle2, color: '#7A7A7A' },
  other: { label: CATEGORY_LABELS.other, icon: Circle, color: '#555555' },
};

/** Palette des graphiques : rouges, oranges et neutres (jamais de vert). */
export const CHART = {
  red: '#FF3434',
  orange: '#FF7138',
  amber: '#FFC24D',
  peach: '#FFB38F',
  grid: '#232323',
  axis: '#6b6b6b',
  muted: '#929292',
};
