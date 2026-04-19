import {
  BookOpen,
  CalendarDays,
  Users,
  NotebookPen,
  Highlighter,
  Bookmark,
  Activity,
  Music2,
  Settings,
} from 'lucide-react';

/** Navegación principal compartida entre Sidebar y menú TemploOS (cabecera). */
export const MAIN_NAV_ITEMS = [
  { Icon: BookOpen, label: 'Lectura Bíblica', path: '/' },
  { Icon: CalendarDays, label: 'Calendario', path: '/calendar' },
  { Icon: Users, label: 'Grupos de Estudio', path: '/groups' },
  { Icon: NotebookPen, label: 'Notas', path: '/notes' },
  { Icon: Highlighter, label: 'Resaltados', path: '/highlights' },
  { Icon: Bookmark, label: 'Marcadores', path: '/bookmarks' },
  { Icon: Activity, label: 'Progreso', path: '/progress' },
  { Icon: Music2, label: 'Música', path: '/music' },
];

export const MAIN_NAV_SETTINGS = {
  Icon: Settings,
  label: 'Configuración',
  path: '/settings',
};
