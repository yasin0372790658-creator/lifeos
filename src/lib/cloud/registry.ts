// ═══════════════════════════════════════════════════════════════════════════════
// Provider Registry — Central catalog of all supported cloud providers.
// Phase 2: Provider definitions, metadata, and registry.
// ═══════════════════════════════════════════════════════════════════════════════

import type { ProviderMetadata, ProviderStatus } from './providers'

// ─── Provider Definitions ─────────────────────────────────────────────────────

export const PROVIDERS: ProviderMetadata[] = [
  // ── MEGA (هنوز پیاده‌سازی نشده — وضعیت صادقانه) ──
  {
    id: 'mega',
    name: 'MEGA',
    nameEn: 'MEGA',
    icon: '🔴',
    description: 'فضای ابری رمزنگاری‌شده MEGA — پیاده‌سازی به‌زودی',
    whatIsIt: 'سرویس ذخیره‌سازی ابری با رمزنگاری سرتاسری (End-to-End Encryption). اتصال آن از طریق SDK رسمی MEGA انجام خواهد شد.',
    authenticationType: 'login',
    freeStorageInfo: '~20 GB',
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: false, upload: false, download: false, delete: false,
      folders: true, quota: true, multipartUpload: false, resumeUpload: false,
    },
    documentationUrl: 'https://mega.io/developers',
    supportStatus: 'beta',
    setupInstructions: [
      'اتصال MEGA از طریق SDK رسمی در نسخه‌ی بعدی فعال می‌شود.',
      'تا آن زمان می‌توانید از فضای سازگار با S3 یا WebDAV استفاده کنید.',
    ],
    requiredFields: [],
    optionalFields: [],
    sensitiveFields: ['password'],
  },

  // ── Google Drive (OAuth — پیاده‌سازی‌شده: scope محدود drive.appdata) ──
  {
    id: 'google-drive',
    name: 'Google Drive',
    nameEn: 'Google Drive',
    icon: '🟢',
    description: 'فضای ابری گوگل — OAuth رسمی، دسترسی فقط به پوشه‌ی اختصاصی اپ',
    whatIsIt: 'سرویس ابری گوگل. LifeOS فقط یک پوشه‌ی مخفی اختصاصی (appDataFolder) برای داده‌ی خودش می‌سازد و به هیچ فایل دیگری از درایو شما دسترسی ندارد.',
    authenticationType: 'oauth',
    freeStorageInfo: '15 GB',
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: true, upload: true, download: true, delete: true,
      folders: true, quota: true, multipartUpload: true, resumeUpload: false,
    },
    documentationUrl: 'https://developers.google.com/drive/api/v3/about-sdk',
    supportStatus: 'supported',
    setupInstructions: [
      'به Google Cloud Console بروید و یک OAuth Client ID (نوع Desktop) بسازید.',
      'در بخش «OAuth consent screen» حالت External را انتخاب و اپ خود را تست‌شده کنید.',
      'Client ID را در این صفحه وارد کنید — Client Secret لازم نیست (PKCE).',
      'دکمه‌ی ورود با گوگل را بزنید و در مرورگر باز‌شده اجازه بدهید.',
      'فقط دسترسی به پوشه‌ی مخفی اپ درخواست می‌شود — نه کل درایو شما.',
    ],
    requiredFields: [
      { key: 'clientId', label: 'OAuth Client ID', type: 'text', placeholder: '1234567890-xxxx.apps.googleusercontent.com', required: true, helpText: 'از Google Cloud Console → APIs & Services → Credentials' },
    ],
    optionalFields: [],
    sensitiveFields: [],
  },

  // ── OneDrive (OAuth — پیاده‌سازی‌شده: scope محدود AppFolder) ──
  {
    id: 'onedrive',
    name: 'OneDrive',
    nameEn: 'OneDrive',
    icon: '🔵',
    description: 'فضای ابری مایکروسافت — Microsoft Graph، دسترسی فقط به پوشه‌ی اختصاصی اپ',
    whatIsIt: 'سرویس ابری مایکروسافت از طریق Microsoft Graph API. LifeOS فقط به پوشه‌ی مخفی approot خودش دسترسی دارد.',
    authenticationType: 'oauth',
    freeStorageInfo: '5 GB',
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: true, upload: true, download: true, delete: true,
      folders: true, quota: true, multipartUpload: false, resumeUpload: false,
    },
    documentationUrl: 'https://learn.microsoft.com/en-us/graph/api/resources/drive',
    supportStatus: 'supported',
    setupInstructions: [
      'به Azure Portal → App registrations بروید و یک اپ جدید بسازید.',
      'Redirect URI از نوع «Mobile and desktop applications» با مقدار http://127.0.0.1 اضافه کنید.',
      'در «API permissions» فقط delegated permissionهای Files.ReadWrite.AppFolder و User.Read را بدهید.',
      'Application (client) ID را در این صفحه وارد کنید — Secret لازم نیست (PKCE).',
      'دکمه‌ی ورود با مایکروسافت را بزنید.',
    ],
    requiredFields: [
      { key: 'clientId', label: 'Application (client) ID', type: 'text', placeholder: '00000000-0000-0000-0000-000000000000', required: true },
    ],
    optionalFields: [],
    sensitiveFields: [],
  },

  // ── Dropbox (OAuth — به‌زودی) ──
  {
    id: 'dropbox',
    name: 'Dropbox',
    nameEn: 'Dropbox',
    icon: '📦',
    description: 'فضای ابری دراپ‌باکس — اتصال با OAuth (به‌زودی)',
    whatIsIt: 'سرویس ابری دراپ‌باکس از طریق API رسمی.',
    authenticationType: 'oauth',
    freeStorageInfo: '2 GB',
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: true, upload: false, download: false, delete: false,
      folders: true, quota: true, multipartUpload: false, resumeUpload: true,
    },
    documentationUrl: 'https://www.dropbox.com/developers',
    supportStatus: 'beta',
    setupInstructions: ['اتصال Dropbox با OAuth رسمی در نسخه‌ی بعدی فعال می‌شود.'],
    requiredFields: [],
    optionalFields: [],
    sensitiveFields: [],
  },

  // ── Box (OAuth — به‌زودی) ──
  {
    id: 'box',
    name: 'Box',
    nameEn: 'Box',
    icon: '🟦',
    description: 'فضای ابری Box — اتصال با OAuth (به‌زودی)',
    whatIsIt: 'سرویس ابری Box از طریق API رسمی.',
    authenticationType: 'oauth',
    freeStorageInfo: '10 GB',
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: true, upload: false, download: false, delete: false,
      folders: true, quota: true, multipartUpload: false, resumeUpload: false,
    },
    documentationUrl: 'https://developer.box.com',
    supportStatus: 'limited',
    setupInstructions: ['اتصال Box با OAuth رسمی در نسخه‌ی بعدی فعال می‌شود.'],
    requiredFields: [],
    optionalFields: [],
    sensitiveFields: [],
  },

  // ── pCloud (در حال بررسی API) ──
  {
    id: 'pcloud',
    name: 'pCloud',
    nameEn: 'pCloud',
    icon: '🟩',
    description: 'فضای ابری pCloud — در حال بررسی API رسمی',
    whatIsIt: 'سرویس ابری pCloud. فعال‌سازی فقط در صورت مناسب‌بودن API رسمی برای نیازهای ما انجام می‌شود — پشتیبانی ساختگی نخواهیم داشت.',
    authenticationType: 'oauth',
    freeStorageInfo: "Check provider's current plan",
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: true, upload: false, download: false, delete: false,
      folders: true, quota: true, multipartUpload: false, resumeUpload: false,
    },
    documentationUrl: 'https://docs.pcloud.com',
    supportStatus: 'unavailable',
    setupInstructions: ['فعلاً غیرفعال است.'],
    requiredFields: [],
    optionalFields: [],
    sensitiveFields: [],
  },

  // ── S3-Compatible (Generic) ──
  {
    id: 's3',
    name: 'S3-Compatible Storage',
    nameEn: 'S3-Compatible',
    icon: '☁️',
    description: 'ذخیره‌سازی S3 — سازگار با AWS, Backblaze, Wasabi, آروان و دیگران',
    whatIsIt: 'استاندارد ذخیره‌سازی ابری Object Storage که توسط اکثر سرویس‌دهندگان پشتیبانی می‌شود.',
    authenticationType: 'apikey',
    freeStorageInfo: 'Depends on provider',
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: false, upload: true, download: true, delete: true,
      folders: true, quota: true, multipartUpload: true, resumeUpload: true,
    },
    documentationUrl: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html',
    supportStatus: 'supported',
    setupInstructions: [
      'وارد پنل سرویس‌دهنده ابری خود شوید.',
      'بخش Object Storage / S3 را باز کنید.',
      'یک Bucket جدید بسازید.',
      'Access Key و Secret Key ایجاد کنید.',
      'Endpoint و نام Bucket را کپی کنید.',
      'اطلاعات را در اینجا وارد کنید.',
      'Test Connection را بزنید.',
    ],
    requiredFields: [
      { key: 'endpoint', label: 'Endpoint URL', type: 'url', placeholder: 'https://s3.example.com', required: true },
      { key: 'region', label: 'Region', type: 'text', placeholder: 'us-east-1', required: false },
      { key: 'bucket', label: 'Bucket Name', type: 'text', placeholder: 'lifeos-backup', required: true },
      { key: 'accessKey', label: 'Access Key', type: 'text', placeholder: 'AKIA...', required: true },
      { key: 'secretKey', label: 'Secret Key', type: 'password', required: true },
    ],
    optionalFields: [
      { key: 'pathPrefix', label: 'Path Prefix (optional)', type: 'text', placeholder: 'lifeos/', helpText: 'مسیر اختیاری داخل Bucket' },
    ],
    sensitiveFields: ['secretKey'],
  },

  // ── WebDAV ──
  {
    id: 'webdav',
    name: 'WebDAV',
    nameEn: 'WebDAV',
    icon: '🌐',
    description: 'ذخیره‌سازی WebDAV — سازگار با Nextcloud, OwnCloud و دیگران',
    whatIsIt: 'پروتکل استاندارد برای دسترسی به فایل‌ها روی سرورهای WebDAV.',
    authenticationType: 'webdav',
    freeStorageInfo: 'Depends on provider',
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: false, upload: true, download: true, delete: true,
      folders: true, quota: false, multipartUpload: false, resumeUpload: false,
    },
    documentationUrl: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Basics_of_HTTP/WebDAV',
    supportStatus: 'supported',
    setupInstructions: [
      'وارد پنل سرویس‌دهنده خود شوید.',
      'تنظیمات WebDAV را پیدا کنید.',
      'آدرس WebDAV را کپی کنید.',
      'نام کاربری و رمز عبور (یا App Password) را وارد کنید.',
      'Test Connection را بزنید.',
    ],
    requiredFields: [
      { key: 'url', label: 'Server URL', type: 'url', placeholder: 'https://example.com/remote.php/dav/files/user/', required: true },
      { key: 'username', label: 'Username', type: 'text', required: true },
      { key: 'password', label: 'Password / App Password', type: 'password', required: true },
    ],
    optionalFields: [],
    sensitiveFields: ['password'],
  },

  // ── Parspack (Iranian) ──
  {
    id: 'parspack',
    name: 'Parspack',
    nameEn: 'Parspack',
    icon: '🇮🇷',
    description: 'فضای ابری پارس‌پک — S3-Compatible Object Storage',
    whatIsIt: 'سرویس ابری ایرانی با پشتیبانی از API استاندارد S3.',
    authenticationType: 'apikey',
    freeStorageInfo: 'Check provider\'s current plan',
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: false, upload: true, download: true, delete: true,
      folders: true, quota: true, multipartUpload: true, resumeUpload: true,
    },
    documentationUrl: 'https://parspack.com/docs',
    supportStatus: 'supported',
    setupInstructions: [
      'وارد پنل Parspack شوید.',
      'بخش Object Storage را باز کنید.',
      'یک Bucket جدید بسازید.',
      'Access Key و Secret Key ایجاد کنید.',
      'Endpoint را پیدا کنید.',
      'اطلاعات را وارد کنید.',
      'Test Connection را بزنید.',
    ],
    requiredFields: [
      { key: 'endpoint', label: 'Endpoint URL', type: 'url', placeholder: 'https://s3.parspack.net', required: true },
      { key: 'region', label: 'Region', type: 'text', placeholder: 'tehran', required: false },
      { key: 'bucket', label: 'Bucket Name', type: 'text', placeholder: 'lifeos-backup', required: true },
      { key: 'accessKey', label: 'Access Key', type: 'text', required: true },
      { key: 'secretKey', label: 'Secret Key', type: 'password', required: true },
    ],
    optionalFields: [
      { key: 'pathPrefix', label: 'Path Prefix', type: 'text', placeholder: 'lifeos/' },
    ],
    sensitiveFields: ['secretKey'],
  },

  // ── Liara (Iranian) ──
  {
    id: 'liara',
    name: 'Liara',
    nameEn: 'Liara',
    icon: '🇮🇷',
    description: 'فضای ابری لیارا — S3-Compatible Object Storage',
    whatIsIt: 'سرویس ابری ایرانی با API سازگار با S3.',
    authenticationType: 'apikey',
    freeStorageInfo: 'Check provider\'s current plan',
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: false, upload: true, download: true, delete: true,
      folders: true, quota: true, multipartUpload: true, resumeUpload: true,
    },
    documentationUrl: 'https://docs.liara.ir',
    supportStatus: 'supported',
    setupInstructions: [
      'وارد پنل Liara شوید.',
      'Object Storage را باز کنید.',
      'Bucket بسازید.',
      'Credentials ایجاد کنید.',
      'Endpoint را دریافت کنید.',
      'اطلاعات را وارد کنید.',
      'Test Connection را بزنید.',
    ],
    requiredFields: [
      { key: 'endpoint', label: 'Endpoint URL', type: 'url', placeholder: 'https://storage.iran.liara.space', required: true },
      { key: 'region', label: 'Region', type: 'text', placeholder: 'default', required: false },
      { key: 'bucket', label: 'Bucket Name', type: 'text', required: true },
      { key: 'accessKey', label: 'Access Key', type: 'text', required: true },
      { key: 'secretKey', label: 'Secret Key', type: 'password', required: true },
    ],
    optionalFields: [
      { key: 'pathPrefix', label: 'Path Prefix', type: 'text', placeholder: 'lifeos/' },
    ],
    sensitiveFields: ['secretKey'],
  },

  // ── ArvanCloud (Iranian) ──
  {
    id: 'arvancloud',
    name: 'ArvanCloud',
    nameEn: 'ArvanCloud',
    icon: '🇮🇷',
    description: 'فضای ابری آروان — S3-Compatible Object Storage',
    whatIsIt: 'سرویس ابری ایرانی با پشتیبانی از S3 API.',
    authenticationType: 'apikey',
    freeStorageInfo: 'Check provider\'s current plan',
    freeStorageLastVerified: '2026-08-20',
    capabilities: {
      oauth: false, upload: true, download: true, delete: true,
      folders: true, quota: true, multipartUpload: true, resumeUpload: true,
    },
    documentationUrl: 'https://wiki.arvancloud.ir/en/object-storage',
    supportStatus: 'supported',
    setupInstructions: [
      'وارد پنل ArvanCloud شوید.',
      'Object Storage را باز کنید.',
      'Bucket بسازید.',
      'API Key ایجاد کنید.',
      'Endpoint را کپی کنید.',
      'اطلاعات را وارد کنید.',
      'Test Connection را بزنید.',
    ],
    requiredFields: [
      { key: 'endpoint', label: 'Endpoint URL', type: 'url', placeholder: 'https://ir-thr-at1.arvanstorage.ir', required: true },
      { key: 'region', label: 'Region', type: 'text', placeholder: 'ir-thr-at1', required: false },
      { key: 'bucket', label: 'Bucket Name', type: 'text', required: true },
      { key: 'accessKey', label: 'Access Key', type: 'text', required: true },
      { key: 'secretKey', label: 'Secret Key', type: 'password', required: true },
    ],
    optionalFields: [
      { key: 'pathPrefix', label: 'Path Prefix', type: 'text', placeholder: 'lifeos/' },
    ],
    sensitiveFields: ['secretKey'],
  },
]

// ─── Registry Helpers ─────────────────────────────────────────────────────────

export function getProviderById(id: string): ProviderMetadata | undefined {
  return PROVIDERS.find(p => p.id === id)
}

export function getSupportedProviders(): ProviderMetadata[] {
  return PROVIDERS.filter(p => p.supportStatus === 'supported')
}

export function getAvailableProviders(): ProviderMetadata[] {
  return PROVIDERS.filter(p => p.supportStatus !== 'unavailable')
}

export function getIranianProviders(): ProviderMetadata[] {
  return PROVIDERS.filter(p => p.id === 'parspack' || p.id === 'liara' || p.id === 'arvancloud')
}

export function getOAuthProviders(): ProviderMetadata[] {
  return PROVIDERS.filter(p => p.authenticationType === 'oauth')
}

export function getS3Providers(): ProviderMetadata[] {
  return PROVIDERS.filter(p =>
    p.id === 's3' || p.id === 'parspack' || p.id === 'liara' || p.id === 'arvancloud'
  )
}
