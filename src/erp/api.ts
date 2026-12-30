export interface StaffRoleRef {
  id: string;
  name: string;
  display_name: string;
}

export interface StaffUser {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  isSuperAdmin: boolean;
  trainerId: string | null;
  roles: StaffRoleRef[];
  permissions: Record<string, 'own' | 'assigned' | 'all'>;
}

export interface FeatureFlags {
  ENABLE_CUSTOM_ROLES: boolean;
  ENABLE_ADMISSIONS_INBOX: boolean;
  ENABLE_AI_SUPPORT: boolean;
  ENABLE_CALENDLY: boolean;
  ENABLE_ONLINE_PAYMENTS: boolean;
  WHATSAPP_ATTENDANCE_REMINDER_SENDING: boolean;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  needsBootstrap: boolean;
  sandboxSeeded: boolean;
  user: StaffUser | null;
  featureFlags: FeatureFlags;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function erpFetch<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, (data as { error?: string })?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function can(user: StaffUser | null, module: string, action = 'read'): boolean {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  return Boolean(user.permissions?.[`${module}:${action}`]);
}

export function formatInrMinor(amountMinor: number | null | undefined): string {
  if (amountMinor === null || amountMinor === undefined || !Number.isFinite(amountMinor)) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

export function formatIstShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function todayIstLocal(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}-${parts.find((p) => p.type === 'day')?.value}`;
}
