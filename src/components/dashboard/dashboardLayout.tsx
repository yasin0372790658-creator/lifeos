// ═══════════════════════════════════════════════════════════════════════════════
// Dashboard Widget Registry + Default Layouts (react-grid-layout v2)
// ═══════════════════════════════════════════════════════════════════════════════

import type { Layout, LayoutItem, ResponsiveLayouts } from 'react-grid-layout'
import {
  ClockWidget, StatsWidget, QuoteWidget, TasksWidget,
  MoodWidget, CalendarWidget, HabitsWidget, WeekWidget, RhythmWidget,
} from '../DashboardWidgets'

// ── Widget Registry ──

export interface WidgetMeta {
  id: string
  label: string
  icon: string
  component: React.ComponentType<any>
  defaultProps?: Record<string, any>
  defaultLayout: Record<string, LayoutItem>
}

export const DASHBOARD_WIDGETS: Record<string, WidgetMeta> = {
  clock: {
    id: 'clock', label: 'ساعت', icon: '🕐', component: ClockWidget,
    // ۶ ردیف: هم دیجیتال راحت نفس می‌کشد، هم تم آنالوگ جای یک دایره‌ی واقعی دارد
    defaultLayout: {
      lg: { i: 'clock', x: 0, y: 0, w: 3, h: 6, minW: 2, minH: 3 },
      md: { i: 'clock', x: 0, y: 0, w: 3, h: 6, minW: 2, minH: 3 },
      sm: { i: 'clock', x: 0, y: 0, w: 3, h: 6, minW: 2, minH: 3 },
      xs: { i: 'clock', x: 0, y: 0, w: 2, h: 6, minW: 2, minH: 3 },
    },
  },
  stats: {
    id: 'stats', label: 'آمار', icon: '📊', component: StatsWidget,
    defaultLayout: {
      lg: { i: 'stats', x: 3, y: 0, w: 9, h: 3, minW: 4, minH: 3 },
      md: { i: 'stats', x: 3, y: 0, w: 7, h: 3, minW: 4, minH: 3 },
      sm: { i: 'stats', x: 0, y: 3, w: 3, h: 3, minW: 3, minH: 3 },
      xs: { i: 'stats', x: 0, y: 3, w: 2, h: 3, minW: 2, minH: 3 },
    },
  },
  quote: {
    id: 'quote', label: 'جمله‌ی انگیزشی', icon: '💬', component: QuoteWidget,
    // حداقل ارتفاع ۱ ردیف — ویجت جمله می‌تواند تا نصف ارتفاع قبلی کوچک شود
    defaultLayout: {
      lg: { i: 'quote', x: 0, y: 3, w: 6, h: 2, minW: 2, minH: 1 },
      md: { i: 'quote', x: 0, y: 3, w: 5, h: 2, minW: 2, minH: 1 },
      sm: { i: 'quote', x: 0, y: 6, w: 3, h: 2, minW: 2, minH: 1 },
      xs: { i: 'quote', x: 0, y: 6, w: 2, h: 2, minW: 2, minH: 1 },
    },
  },
  cal: {
    id: 'cal', label: 'تقویم', icon: '📅', component: CalendarWidget,
    // مثل بقیه‌ی ویجت‌ها — بدون قفل و بدون سقف: ارتفاع/عرض آزادانه drag می‌شود.
    // محتوای تقویم داخل ScalingWidget مقیاس می‌شود و گرید ماه ارتجاعی است
    // (minmax(30px,1fr))، پس در هر اندازه‌ای فرم به‌هم نمی‌ریزد.
    defaultLayout: {
      lg: { i: 'cal', x: 8, y: 3, w: 4, h: 10, minW: 3, minH: 7 },
      md: { i: 'cal', x: 6, y: 3, w: 4, h: 10, minW: 3, minH: 7 },
      sm: { i: 'cal', x: 0, y: 8, w: 6, h: 13, minW: 4, minH: 9 },
      xs: { i: 'cal', x: 0, y: 8, w: 2, h: 10, minW: 2, minH: 8 },
    },
  },
  tasks: {
    id: 'tasks', label: 'تسک‌های امروز', icon: '📋', component: TasksWidget,
    defaultLayout: {
      lg: { i: 'tasks', x: 0, y: 5, w: 6, h: 4, minW: 3, minH: 4 },
      md: { i: 'tasks', x: 0, y: 5, w: 5, h: 4, minW: 3, minH: 4 },
      sm: { i: 'tasks', x: 0, y: 13, w: 3, h: 4, minW: 2, minH: 4 },
      xs: { i: 'tasks', x: 0, y: 13, w: 2, h: 4, minW: 2, minH: 4 },
    },
  },
  mood: {
    id: 'mood', label: 'حس‌وحال امروز', icon: '🌡️', component: MoodWidget,
    // دو ردیف نوار ۱۰ قسمتی + برچسب‌ها — زیر minH نوارها بریده می‌شوند
    defaultLayout: {
      lg: { i: 'mood', x: 0, y: 9, w: 6, h: 4, minW: 3, minH: 4 },
      md: { i: 'mood', x: 0, y: 9, w: 5, h: 4, minW: 3, minH: 4 },
      sm: { i: 'mood', x: 0, y: 17, w: 3, h: 4, minW: 2, minH: 4 },
      xs: { i: 'mood', x: 0, y: 17, w: 2, h: 4, minW: 2, minH: 4 },
    },
  },
  habits: {
    id: 'habits', label: 'عادت‌های امروز', icon: '🔄', component: HabitsWidget,
    defaultLayout: {
      lg: { i: 'habits', x: 6, y: 9, w: 6, h: 4, minW: 3, minH: 4 },
      md: { i: 'habits', x: 5, y: 9, w: 5, h: 4, minW: 3, minH: 4 },
      sm: { i: 'habits', x: 0, y: 21, w: 3, h: 4, minW: 2, minH: 4 },
      xs: { i: 'habits', x: 0, y: 21, w: 2, h: 4, minW: 2, minH: 4 },
    },
  },
  week: {
    id: 'week', label: 'هفته‌ی گذشته', icon: '📈', component: WeekWidget,
    // چارت ۱۱۰px + عنوان — زیر این اندازه نمودار محو می‌شود
    defaultLayout: {
      lg: { i: 'week', x: 0, y: 13, w: 12, h: 4, minW: 4, minH: 4 },
      md: { i: 'week', x: 0, y: 13, w: 10, h: 4, minW: 4, minH: 4 },
      sm: { i: 'week', x: 0, y: 25, w: 3, h: 4, minW: 3, minH: 4 },
      xs: { i: 'week', x: 0, y: 25, w: 2, h: 4, minW: 2, minH: 4 },
    },
  },
  rhythm: {
    id: 'rhythm', label: 'ثبات و ریتم', icon: '🎯', component: RhythmWidget,
    // هیت‌مپ ۱۳ هفته‌ای + خلاصه — عرض کافی برای اسکرول افقی جدول
    defaultLayout: {
      lg: { i: 'rhythm', x: 0, y: 17, w: 12, h: 4, minW: 4, minH: 4 },
      md: { i: 'rhythm', x: 0, y: 17, w: 10, h: 4, minW: 4, minH: 4 },
      sm: { i: 'rhythm', x: 0, y: 29, w: 3, h: 4, minW: 3, minH: 4 },
      xs: { i: 'rhythm', x: 0, y: 29, w: 2, h: 4, minW: 2, minH: 4 },
    },
  },
}

// ── Generate default responsive layouts ──

export function getDefaultLayouts(): ResponsiveLayouts {
  const lg: LayoutItem[] = []
  const md: LayoutItem[] = []
  const sm: LayoutItem[] = []
  const xs: LayoutItem[] = []
  const xxs: LayoutItem[] = []
  for (const meta of Object.values(DASHBOARD_WIDGETS)) {
    if (meta.defaultLayout.lg) lg.push({ ...meta.defaultLayout.lg })
    if (meta.defaultLayout.md) md.push({ ...meta.defaultLayout.md })
    if (meta.defaultLayout.sm) sm.push({ ...meta.defaultLayout.sm })
    if (meta.defaultLayout.xs) xs.push({ ...meta.defaultLayout.xs })
    // xxs = همان xs (تمام‌عرض) — بدون این، چیدمان xxs نرمال‌سازی نمی‌شود
    if (meta.defaultLayout.xs) xxs.push({ ...meta.defaultLayout.xs })
  }
  return { lg, md, sm, xs, xxs } as ResponsiveLayouts
}

// All widget IDs in default order
export const DEFAULT_WIDGET_ORDER = Object.keys(DASHBOARD_WIDGETS)
