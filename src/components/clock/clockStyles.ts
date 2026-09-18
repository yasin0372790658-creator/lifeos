// ═══════════════════════════════════════════════════════════════════════════════
// clockStyles — پنج پس‌زمینه‌ی آماده برای ویجت ساعت
//
// • همه با CSS خالص — هیچ تصویر/فونت/کتابخانه‌ای اضافه نمی‌شود (حجم ≈ صفر).
// • هیچ انیمیشنی ندارند: فقط گرادیان/شکل ثابت — با کوچک‌وبزرگ‌شدن ویجت هیچ
//   منطق اندازه‌گیری‌ای در کار نیست، پس پرش/فلیکر ممکن نیست.
// • پالت از هویت خود اپ: بنفش ‎#4B3F72‎، آبی ‎#6E9FFF‎، کهربایی ‎#F2A65A‎.
// • لایه‌ها absolute + pointerEvents:none هستند و زیر محتوا (zIndex:2) می‌نشینند.
// ═══════════════════════════════════════════════════════════════════════════════

import type { CSSProperties } from 'react'

export type ClockStyleId = 'classic' | 'aurora' | 'mesh' | 'minimal' | 'neon'

export interface ClockStyle {
  id: ClockStyleId
  label: string
  /** پس‌زمینه‌ی ریشه‌ی ویجت */
  base: string
  /** سایه‌ی ویجت (اختیاری — پیش‌فرض بنفشِ همیشگی) */
  shadow?: string
  /** لایه‌های تزئینی absolute روی ریشه */
  layers?: CSSProperties[]
  /** پیش‌نمایش کوچک در تنظیمات */
  swatch: string
}

const SOFT_CIRCLE: CSSProperties = {
  position: 'absolute',
  borderRadius: '50%',
  pointerEvents: 'none',
}

export const CLOCK_STYLES: Record<ClockStyleId, ClockStyle> = {
  // ۱) کلاسیک — همان هویت اصلی ویجت (گرادیان بنفش + دو دایره‌ی ملایم)
  classic: {
    id: 'classic',
    label: 'کلاسیک',
    base: 'linear-gradient(135deg, #4B3F72 0%, #2A1F5C 100%)',
    layers: [
      { ...SOFT_CIRCLE, bottom: -30, left: -20, width: 120, height: 120, background: 'rgba(110,159,255,0.12)' },
      { ...SOFT_CIRCLE, top: -20, left: 40, width: 70, height: 70, background: 'rgba(242,166,90,0.08)' },
    ],
    swatch: 'linear-gradient(135deg, #4B3F72, #2A1F5C)',
  },

  // ۲) شفق (Aurora) — لکه‌های نرمِ محو روی شبِ نیلی؛ مُدِ رایج اپ‌های بهره‌وری
  aurora: {
    id: 'aurora',
    label: 'شفق',
    base: 'linear-gradient(165deg, #262052 0%, #191540 100%)',
    layers: [
      // لکه‌ی آبی بزرگ بالا-چپ (blur سنگین = نرمی شفق)
      { ...SOFT_CIRCLE, top: -70, left: -50, width: 260, height: 260, background: 'rgba(110,159,255,0.30)', filter: 'blur(46px)' },
      // لکه‌ی بنفش میانه
      { ...SOFT_CIRCLE, top: '30%', right: -90, width: 240, height: 240, background: 'rgba(148,110,255,0.22)', filter: 'blur(52px)' },
      // گرایش کهربایی پایین — گرمای هویت اپ
      { ...SOFT_CIRCLE, bottom: -80, left: '15%', width: 220, height: 220, background: 'rgba(242,166,90,0.16)', filter: 'blur(50px)' },
    ],
    swatch: 'radial-gradient(circle at 30% 20%, rgba(110,159,255,0.55), transparent 60%), radial-gradient(circle at 75% 80%, rgba(242,166,90,0.4), transparent 55%), #1B1740',
  },

  // ۳) مش (Mesh) — چند لکه‌ی رنگی در یک گرادیان واحد؛ نقاشی‌گونه و شارپ‌تر از شفق
  mesh: {
    id: 'mesh',
    label: 'مش',
    // همه‌چیز در یک background-image — بدون div اضافه
    base: [
      'radial-gradient(ellipse 90% 70% at 18% 12%, rgba(110,159,255,0.28), transparent 55%)',
      'radial-gradient(ellipse 80% 60% at 85% 25%, rgba(242,166,90,0.20), transparent 55%)',
      'radial-gradient(ellipse 90% 70% at 50% 95%, rgba(176,72,107,0.26), transparent 55%)',
      'linear-gradient(135deg, #2B2050 0%, #20264A 100%)',
    ].join(', '),
    swatch: 'radial-gradient(circle at 25% 25%, rgba(110,159,255,0.5), transparent 55%), radial-gradient(circle at 75% 30%, rgba(242,166,90,0.4), transparent 50%), radial-gradient(circle at 55% 85%, rgba(176,72,107,0.45), transparent 55%), #232650',
  },

  // ۴) مینیمال — تقریباً تخت؛ فقط یک حلقه‌ی کم‌رنگ برای ظرافت
  minimal: {
    id: 'minimal',
    label: 'مینیمال',
    base: 'linear-gradient(180deg, #232040 0%, #1A1730 100%)',
    layers: [
      // حلقه‌ی بزرگ خیلی کم‌رنگ — نیمه‌بیرون از کادر
      {
        position: 'absolute', top: -110, left: '50%', transform: 'translateX(-50%)',
        width: 300, height: 300, borderRadius: '50%',
        border: '1px solid rgba(255,255,255,0.06)', pointerEvents: 'none',
      },
      {
        position: 'absolute', top: -70, left: '50%', transform: 'translateX(-50%)',
        width: 220, height: 220, borderRadius: '50%',
        border: '1px solid rgba(255,255,255,0.04)', pointerEvents: 'none',
      },
    ],
    swatch: 'linear-gradient(180deg, #232040, #1A1730)',
  },

  // ۵) شبکه‌ی نئون — شخصیت‌دار: خطوط شبکه + هاله‌ی افق (سینث‌وِیو)
  neon: {
    id: 'neon',
    label: 'نئون',
    base: [
      // شبکه — خطوط افقی/عمودی کم‌رنگ
      'repeating-linear-gradient(0deg, rgba(110,159,255,0.08) 0 1px, transparent 1px 26px)',
      'repeating-linear-gradient(90deg, rgba(110,159,255,0.08) 0 1px, transparent 1px 26px)',
      // هاله‌ی آبی از پایین (افق)
      'radial-gradient(ellipse 120% 65% at 50% 115%, rgba(110,159,255,0.30), transparent 62%)',
      // گرمای کهربایی بالا-راست
      'radial-gradient(ellipse 70% 45% at 88% -10%, rgba(242,166,90,0.16), transparent 60%)',
      'linear-gradient(180deg, #12102A 0%, #0F0D22 100%)',
    ].join(', '),
    swatch: 'repeating-linear-gradient(0deg, rgba(110,159,255,0.25) 0 1px, transparent 1px 7px), repeating-linear-gradient(90deg, rgba(110,159,255,0.25) 0 1px, transparent 1px 7px), radial-gradient(circle at 50% 95%, rgba(110,159,255,0.5), transparent 60%), #12102A',
  },
}

export const CLOCK_STYLE_IDS = Object.keys(CLOCK_STYLES) as ClockStyleId[]

export function clockStyleOf(id: string | undefined): ClockStyle {
  return (id && id in CLOCK_STYLES ? CLOCK_STYLES[id as ClockStyleId] : CLOCK_STYLES.classic)
}
