export function formatPersianTime(iso: string): string {
  try {
    const date = new Date(iso);
    return new Intl.DateTimeFormat('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '';
  }
}

export function formatPersianDateTime(iso: string): string {
  try {
    const date = new Date(iso);
    const now = new Date();
    const sameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();

    if (sameDay) {
      return `امروز، ${formatPersianTime(iso)}`;
    }

    return new Intl.DateTimeFormat('fa-IR', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '';
  }
}

export function formatCallDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function normalizeDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function normalizeDialTarget(value: string): string {
  return normalizeDigits(value).replace(/[^\d+*#]/g, '');
}

export function isUssdCode(value: string): boolean {
  const clean = normalizeDialTarget(value);
  return clean.includes('*') || clean.includes('#');
}

const AVATAR_COLORS = [
  'bg-[#5E5CE6]',
  'bg-[#6D28D9]',
  'bg-[#0284C7]',
  'bg-[#DC2626]',
  'bg-[#10B981]',
  'bg-[#EC4899]',
  'bg-[#DB2777]',
  'bg-[#4F46E5]',
];

export function getAvatarColorClass(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function getAvatarInitial(label: string): string | null {
  const cleaned = label.replace(/^[.\s*#@+-]+/, '').trim();
  if (!cleaned) return null;
  const firstChar = cleaned.charAt(0);
  if (/^[a-zA-Z\u0600-\u06FF]$/.test(firstChar)) {
    return firstChar.toUpperCase();
  }
  return null;
}
