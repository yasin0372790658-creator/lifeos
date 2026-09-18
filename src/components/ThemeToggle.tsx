// ═══════════════════════════════════════════════════════════════════════════════
// ThemeToggle — سوییچ انیمیشنی روز/شب
//
// مکانیکِ نمونه‌ی مرجع: چک‌باکس مخفی + حالت‌های CSS با :has(input:checked).
// «چک‌شده = روز»: خورشید بالا می‌آید، ماه فرود می‌آید، ستاره‌ها محو می‌شوند،
// ابرها ظاهر می‌شوند، تپه‌ها از شبِ سرمه‌ای به طلایی می‌روند و دستگیره به راست
// می‌لغزد. رنگ‌ها عمداً مستقل از تم اپ هستند تا در هر دو حالت خوانا بماند.
// ═══════════════════════════════════════════════════════════════════════════════

export default function ThemeToggle({ dark, onToggle, size = 'md' }: {
  dark: boolean                // حالت فعلی واقعی (light/dark/auto → dark)
  onToggle: (light: boolean) => void  // کلیک: مقدار جدید (روز = true)
  size?: 'sm' | 'md'
}) {
  const light = !dark
  const dims = size === 'sm' ? { width: 68, height: 30 } : { width: 84, height: 37 }
  return (
    <label
      className="theme-switch"
      style={dims}
      title={light ? 'حالت شب' : 'حالت روز'}
      aria-label={light ? 'تغییر به حالت شب' : 'تغییر به حالت روز'}
    >
      <input
        type="checkbox"
        checked={light}
        onChange={() => onToggle(!light)}
      />
      <svg className="ts-svg" viewBox="0 0 160 70" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        {/* ستاره‌ها — با روز محو و بالا می‌روند */}
        <g className="ts-stars">
          <circle cx="85" cy="20" r="1.5" />
          <circle cx="105" cy="35" r="1" />
          <circle cx="140" cy="15" r="2" />
          <circle cx="115" cy="10" r="1.5" />
          <circle cx="70" cy="40" r="1" />
        </g>
        {/* ابرها — با روز ظاهر می‌شوند */}
        <g className="ts-clouds">
          <path d="M 45 30 A 6 6 0 0 1 51 24 A 8 8 0 0 1 65 24 A 6 6 0 0 1 71 30 Z" opacity="0.9" />
          <path d="M 90 25 A 5 5 0 0 1 95 20 A 7 7 0 0 1 107 20 A 5 5 0 0 1 112 25 Z" opacity="0.6" />
        </g>
        {/* خورشید — شب پنهان، با روز بالا می‌آید */}
        <circle className="ts-sun" cx="45" cy="35" r="14" />
        {/* ماه — با روز فرود می‌آید */}
        <path className="ts-moon" d="M 115 15 C 122 15 128 21 128 29 C 128 37 122 43 115 43 C 118 40 120 35 120 29 C 120 23 118 18 115 15 Z" />
        {/* تپه‌ها */}
        <path className="ts-hill-back" d="M0,70 L0,50 L20,40 L45,55 L75,30 L110,50 L140,35 L160,45 L160,70 Z" />
        <path className="ts-hill-front" d="M0,70 L0,60 L30,45 L60,65 L90,40 L130,60 L160,50 L160,70 Z" />
        {/* دستگیره — با روز به راست می‌لغزد و ماه را می‌پوشاند */}
        <circle className="ts-knob" cx="35" cy="35" r="28" />
      </svg>
    </label>
  )
}