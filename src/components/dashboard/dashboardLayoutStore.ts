import type { LayoutItem, ResponsiveLayouts } from 'react-grid-layout'
import { DASHBOARD_WIDGETS, getDefaultLayouts } from './dashboardLayout'

const STORAGE_KEY = 'lifeos.dashboard.rgl.layout'
const CURRENT_VERSION = 2

interface PersistedLayout {
  version: number
  layouts: ResponsiveLayouts
  hidden: string[]
}

// ─── Validate a single layout item ──
function isValidLayoutItem(item: any): item is LayoutItem {
  return (
    item &&
    typeof item.i === 'string' &&
    typeof item.x === 'number' &&
    typeof item.y === 'number' &&
    typeof item.w === 'number' &&
    typeof item.h === 'number' &&
    item.w > 0 && item.h > 0
  )
}

// ─── Normalize: merge saved layout with defaults ──
// Ensures every widget in the registry exists in every breakpoint,
// and removes items that no longer exist in the registry.
function normalizeLayouts(
  saved: ResponsiveLayouts,
  defaults: ResponsiveLayouts,
): ResponsiveLayouts {
  const allWidgetIds = Object.keys(DASHBOARD_WIDGETS)
  const result: ResponsiveLayouts = {}

  // ⚠️ xxs حتماً باید اینجا باشد — در غیر این صورت چیدمان ذخیره‌شده‌ی
  // نمایشگرهای باریک هر بار دور ریخته شده و از نو تولید می‌شود
  // (همان باگ «مرتب‌سازی ذخیره نمی‌شود»)
  for (const bp of ['lg', 'md', 'sm', 'xs', 'xxs'] as const) {
    const savedItems = (saved[bp] || []).filter(isValidLayoutItem)
    const defaultItems = (defaults[bp] || []).filter(isValidLayoutItem)

    // Start with a map of saved items by id
    // حداقل‌های (minW/minH) همیشه از رجیستری جدید اعمال می‌شوند — حتی روی
    // چیدمان‌های قدیمی ذخیره‌شده — و اگر اندازه‌ی ذخیره‌شده زیر حداقل باشد،
    // به حداقل بالا برده می‌شود تا محتوای ویجت هرگز بریده نشود.
    const byId = new Map<string, LayoutItem>()
    for (const item of savedItems) {
      const def = defaultItems.find(d => d.i === item.i)
      const merged: LayoutItem = { ...item }
      if (def) {
        merged.minW = def.minW
        merged.minH = def.minH
        // سقف‌ها «فقط» از رجیستری معتبرند — اگر رجیستری برای ویجتی سقف ندارد،
        // سقفِ قدیمیِ ذخیره‌شده باید دور ریخته شود؛ وگرنه مثلاً maxH قدیمیِ
        // حس‌وحال برای همیشه جلوی بزرگ‌کردن ارتفاعش را می‌گیرد (باگ قفل ارتفاع).
        if (def.maxW) { merged.maxW = def.maxW; merged.w = Math.min(merged.w, def.maxW) }
        else { delete merged.maxW }
        if (def.maxH) { merged.maxH = def.maxH; merged.h = Math.min(merged.h, def.maxH) }
        else { delete merged.maxH }
        merged.w = Math.max(merged.w, def.minW ?? 1)
        merged.h = Math.max(merged.h, def.minH ?? 1)
      } else {
        // ویجت دیگر در رجیستری نیست — سقف قدیمیِ ذخیره‌شده دور ریخته شود
        delete merged.maxH
        delete merged.maxW
      }
      byId.set(item.i, merged)
    }

    // For any widget in registry but not in saved layout, add from defaults
    for (const def of defaultItems) {
      if (!byId.has(def.i)) {
        byId.set(def.i, { ...def })
      }
    }

    // Build final layout preserving saved order, with new widgets appended
    const finalItems: LayoutItem[] = []
    const seenIds = new Set<string>()

    // First: saved items in their original order
    for (const item of savedItems) {
      if (byId.has(item.i) && !seenIds.has(item.i)) {
        finalItems.push(byId.get(item.i)!)
        seenIds.add(item.i)
      }
    }

    // Then: any new widgets not yet seen
    for (const def of defaultItems) {
      if (!seenIds.has(def.i)) {
        finalItems.push(byId.get(def.i)!)
        seenIds.add(def.i)
      }
    }

    result[bp] = finalItems
  }

  return result
}

// ─── Load persisted layouts ──
export function loadLayouts(fallback: ResponsiveLayouts): ResponsiveLayouts {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedLayout
      if (parsed?.layouts) {
        // Version check: if stored version differs from current, fall back to defaults
        // This prevents corrupted layouts from old versions
        if (parsed.version && parsed.version !== CURRENT_VERSION) {
          console.warn(`[LifeOS] Layout version mismatch: stored=${parsed.version}, current=${CURRENT_VERSION}. Resetting to defaults.`)
          return fallback
        }
        // Normalize: merge with defaults, validate items
        return normalizeLayouts(parsed.layouts, fallback)
      }
    }
  } catch {}
  return fallback
}

// ─── Save layouts + hidden list ──
export function saveLayouts(layouts: ResponsiveLayouts, hidden: string[]): void {
  const state: PersistedLayout = { version: CURRENT_VERSION, layouts, hidden }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

// ─── Load hidden widget IDs ──
export function loadHidden(layoutsRaw: string | null): string[] {
  try {
    if (layoutsRaw) {
      const parsed = JSON.parse(layoutsRaw) as PersistedLayout
      if (Array.isArray(parsed.hidden)) {
        // Only keep hidden IDs that are valid widget IDs
        const validIds = new Set(Object.keys(DASHBOARD_WIDGETS))
        return parsed.hidden.filter((id: string) => validIds.has(id))
      }
    }
  } catch {}
  return []
}

// ─── Reset to defaults ──
export function resetLayoutStore(defaultLayouts: ResponsiveLayouts): ResponsiveLayouts {
  localStorage.removeItem(STORAGE_KEY)
  return defaultLayouts
}
