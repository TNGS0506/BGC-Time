import { Locale } from '../data/timelyData';

const NOTIF_ENABLED_KEY = 'bgc_time_notif_enabled_v1';
const NOTIF_FIRED_KEY = 'bgc_time_shift_notif_v1';
const REMINDER_OFFSET_MIN = 5;
const REMINDER_WINDOW_MS = 90 * 1000;
const UB_OFFSET_MS = 8 * 3600 * 1000;

export type ShiftReminderKind = 'before5' | 'after5';

export type BrowserNotifPermission = NotificationPermission | 'unsupported';

export function getBrowserNotificationPermission(): BrowserNotifPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function loadNotificationsEnabled(): boolean {
  try {
    return localStorage.getItem(NOTIF_ENABLED_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function saveNotificationsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(NOTIF_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

function loadFiredMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(NOTIF_FIRED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function markFired(key: string, nowMs: number): void {
  const map = loadFiredMap();
  // Prune entries older than 7 days to keep localStorage compact
  const cutoff = nowMs - 7 * 24 * 3600 * 1000;
  for (const [k, ts] of Object.entries(map)) {
    if (typeof ts !== 'number' || ts < cutoff) {
      delete map[k];
    }
  }
  map[key] = nowMs;
  try {
    localStorage.setItem(NOTIF_FIRED_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function hasFiredReminder(
  userId: string,
  workDate: string,
  shiftStart: string,
  kind: ShiftReminderKind,
): boolean {
  const key = `${userId}_${workDate}_${shiftStart}_${kind}`;
  return Boolean(loadFiredMap()[key]);
}

export function markReminderFired(
  userId: string,
  workDate: string,
  shiftStart: string,
  kind: ShiftReminderKind,
  nowMs = Date.now(),
): void {
  const key = `${userId}_${workDate}_${shiftStart}_${kind}`;
  markFired(key, nowMs);
}

/**
 * Formats an HH:MM shift time shifted by deltaMinutes (e.g. -5 -> 08:55, +5 -> 09:05).
 */
export function shiftTimeOffsetLabel(startTime: string, deltaMinutes: number): string {
  const parts = startTime.split(':').map((n) => Number(n));
  if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
    return startTime;
  }
  const total = (((parts[0] * 60 + parts[1] + deltaMinutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Computes the UTC epoch milliseconds of today's (UB UTC+8) shift start time.
 */
export function getUbShiftStartEpochMs(workDate: string, startTime: string): number | null {
  const dateParts = workDate.split('-').map((n) => Number(n));
  const timeParts = startTime.split(':').map((n) => Number(n));
  if (
    dateParts.length !== 3 ||
    timeParts.length < 2 ||
    dateParts.some((n) => !Number.isFinite(n)) ||
    timeParts.some((n) => !Number.isFinite(n))
  ) {
    return null;
  }
  const [year, month, day] = dateParts;
  const [hour, minute] = timeParts;
  return Date.UTC(year, month - 1, day, hour, minute, 0, 0) - UB_OFFSET_MS;
}

/**
 * Checks if either the -5m or +5m work-start reminder is currently due.
 */
export function getDueShiftReminder(params: {
  nowMs: number;
  userId: string;
  workDate: string;
  shiftStart: string;
  alreadyClockedIn: boolean;
}): ShiftReminderKind | null {
  const { nowMs, userId, workDate, shiftStart, alreadyClockedIn } = params;
  if (alreadyClockedIn || !userId) return null;

  const startMs = getUbShiftStartEpochMs(workDate, shiftStart);
  if (startMs === null) return null;

  const beforeTarget = startMs - REMINDER_OFFSET_MIN * 60 * 1000;
  if (
    nowMs >= beforeTarget &&
    nowMs < beforeTarget + REMINDER_WINDOW_MS &&
    !hasFiredReminder(userId, workDate, shiftStart, 'before5')
  ) {
    return 'before5';
  }

  const afterTarget = startMs + REMINDER_OFFSET_MIN * 60 * 1000;
  if (
    nowMs >= afterTarget &&
    nowMs < afterTarget + REMINDER_WINDOW_MS &&
    !hasFiredReminder(userId, workDate, shiftStart, 'after5')
  ) {
    return 'after5';
  }

  return null;
}

export function buildShiftReminderCopy(
  kind: ShiftReminderKind | 'test',
  shiftStart: string,
  locale: Locale,
): { title: string; body: string } {
  if (kind === 'before5') {
    return locale === 'mn'
      ? {
          title: 'Ажил эхлэхэд 5 минут үлдлээ',
          body: `Таны ээлж ${shiftStart}-д эхэлнэ. Цагаа бүртгүүлэхээ бүү мартаарай.`,
        }
      : {
          title: 'Work starts in 5 minutes',
          body: `Your ${shiftStart} shift begins soon. Remember to clock in.`,
        };
  }
  if (kind === 'after5') {
    return locale === 'mn'
      ? {
          title: 'Ажил эхлээд 5 минут өнгөрлөө',
          body: `Та ${shiftStart}-ийн ээлжийн ирцээ хараахан бүртгүүлээгүй байна.`,
        }
      : {
          title: '5 minutes past work start',
          body: `You haven't clocked in for your ${shiftStart} shift yet.`,
        };
  }
  return locale === 'mn'
    ? {
        title: 'BGC Time — Туршилтын мэдэгдэл',
        body: `Ээлж ${shiftStart}-д эхлэхэд 5 минутын өмнө болон 5 минутын дараа мэдэгдэл ирнэ.`,
      }
    : {
        title: 'BGC Time — Test Notification',
        body: `You will be notified 5 min before (${shiftTimeOffsetLabel(shiftStart, -5)}) and 5 min after (${shiftTimeOffsetLabel(shiftStart, 5)}) your ${shiftStart} shift starts.`,
      };
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotifPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      await registerNotificationServiceWorker();
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function showBrowserNotification(
  title: string,
  body: string,
  tag: string,
): Promise<boolean> {
  if (getBrowserNotificationPermission() !== 'granted') {
    return false;
  }
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready.catch(() => null);
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, {
          body,
          tag,
          renotify: true,
        } as NotificationOptions);
        return true;
      }
    }
    new Notification(title, { body, tag });
    return true;
  } catch {
    return false;
  }
}
