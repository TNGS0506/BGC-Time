import { distanceMeters } from '../data/timelyData';

export const TAG_PARAM = 'cp';
export const DEFAULT_CHECKPOINT_RADIUS = 50;
/** An open attendance record older than this is a forgotten clock-out, not a running shift. */
export const MAX_SHIFT_HOURS = 26;

const QUEUE_KEY = 'bgc_time_patrol_scans_v1';
const GPS_WAIT_MS = 20 * 1000;
const UNCLAIMED_LIMIT_MS = 10 * 60 * 1000;
const REPEAT_SCAN_MS = 60 * 1000;

export interface Checkpoint {
  id: string;
  name: string;
  locationId: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  active: boolean;
}

export interface GpsFix {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

export type ScanMethod = 'nfc' | 'link';

export interface CheckpointScan {
  id: string;
  userId: string;
  employeeName: string;
  checkpointId: string;
  checkpointName: string;
  locationId: string;
  workDate: string;
  attendanceId: string | null;
  scannedAtIso: string;
  receivedAtIso: string | null;
  method: ScanMethod;
  gps: GpsFix | null;
}

export interface TrackPoint extends GpsFix {
  recordedAtIso: string;
}

export interface ShiftSpan {
  id: string;
  workDate: string;
  clockInIso: string;
  clockOutIso: string | null;
}

/** A tag read on this phone that the server has not confirmed yet. */
export interface QueuedScan {
  id: string;
  code: string;
  method: ScanMethod;
  scannedAtIso: string;
  /** Null when the tag was opened before anyone signed in. */
  uid: string | null;
  gps: GpsFix | null;
  gpsPending: boolean;
}

export function ubDateStr(ms: number): string {
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export function newTagCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function tagUrl(code: string): string {
  return `${window.location.origin}/?${TAG_PARAM}=${code}`;
}

export function extractTagCode(url: string): string | null {
  try {
    const code = new URL(url).searchParams.get(TAG_PARAM) ?? '';
    return /^[a-f0-9]{32}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

export function shiftAt(shifts: ShiftSpan[], ms: number): ShiftSpan | null {
  return (
    shifts.find((s) => {
      const start = Date.parse(s.clockInIso);
      const end = s.clockOutIso ? Date.parse(s.clockOutIso) : start + MAX_SHIFT_HOURS * 3600 * 1000;
      return ms >= start && ms <= end;
    }) ?? null
  );
}

export type ScanPlace = 'near' | 'far' | 'unknown';

/** Compares where the phone was with where the tag hangs, allowing for GPS error up to 100 m. */
export function scanPlace(
  gps: GpsFix | null,
  checkpoint: Pick<Checkpoint, 'lat' | 'lng' | 'radiusMeters'> | undefined,
): { place: ScanPlace; meters: number | null } {
  if (!gps || !checkpoint) return { place: 'unknown', meters: null };
  const meters = distanceMeters(gps.lat, gps.lng, checkpoint.lat, checkpoint.lng);
  const allowed = checkpoint.radiusMeters + Math.min(gps.accuracyMeters, 100);
  return { place: meters <= allowed ? 'near' : 'far', meters };
}

/** At most one point a minute, and only every five minutes while standing still. */
export function shouldRecordPoint(
  last: (GpsFix & { at: number }) | null,
  next: GpsFix & { at: number },
): boolean {
  if (next.accuracyMeters > 200) return false;
  if (!last) return true;
  const elapsed = next.at - last.at;
  if (elapsed < 60 * 1000) return false;
  return (
    elapsed >= 5 * 60 * 1000 || distanceMeters(last.lat, last.lng, next.lat, next.lng) >= 15
  );
}

export function readGps(): Promise<GpsFix | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(toFix(pos)),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    );
  });
}

export function toFix(pos: GeolocationPosition): GpsFix {
  return {
    lat: Number(pos.coords.latitude.toFixed(6)),
    lng: Number(pos.coords.longitude.toFixed(6)),
    accuracyMeters: Math.round(pos.coords.accuracy),
  };
}

// ---------------------------------------------------------------------------
// Scan queue. localStorage is the only copy, because opening a tag on a phone
// starts a new tab, and the 3-minute sign-out can come before the scan is sent.
// ---------------------------------------------------------------------------
const EMPTY: QueuedScan[] = [];
const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cachedQueue: QueuedScan[] = EMPTY;

export function getScanQueue(): QueuedScan[] {
  const raw = localStorage.getItem(QUEUE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedQueue = raw ? (JSON.parse(raw) as QueuedScan[]) : EMPTY;
    } catch {
      cachedQueue = EMPTY;
    }
  }
  return cachedQueue;
}

function saveQueue(next: QueuedScan[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
  listeners.forEach((fn) => fn());
}

export function subscribeScanQueue(fn: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === QUEUE_KEY) fn();
  };
  listeners.add(fn);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

export function updateQueuedScan(id: string, patch: Partial<QueuedScan>) {
  saveQueue(getScanQueue().map((s) => (s.id === id ? { ...s, ...patch } : s)));
}

export function removeQueuedScan(id: string) {
  saveQueue(getScanQueue().filter((s) => s.id !== id));
}

const lastSeen = new Map<string, number>();

/** Saves a tag read on the phone, then fills in its GPS position. False if it repeats a recent read. */
export function queueScan(code: string, method: ScanMethod, uid: string | null): boolean {
  const now = Date.now();
  const repeated =
    now - (lastSeen.get(code) ?? 0) < REPEAT_SCAN_MS ||
    getScanQueue().some(
      (s) => s.code === code && s.uid === uid && now - Date.parse(s.scannedAtIso) < REPEAT_SCAN_MS,
    );
  if (repeated) return false;
  lastSeen.set(code, now);
  const id = `scan-${now}-${newTagCode().slice(0, 8)}`;
  saveQueue([
    ...getScanQueue(),
    { id, code, method, scannedAtIso: new Date(now).toISOString(), uid, gps: null, gpsPending: true },
  ]);
  void readGps().then((gps) => updateQueuedScan(id, { gps, gpsPending: false }));
  return true;
}

export function isWaitingForGps(scan: QueuedScan, now: number): boolean {
  return scan.gpsPending && now - Date.parse(scan.scannedAtIso) < GPS_WAIT_MS;
}

/** A tag opened while signed out belongs to whoever signs in, but only for a short while. */
export function isUnclaimedTooLong(scan: QueuedScan, now: number): boolean {
  return scan.uid === null && now - Date.parse(scan.scannedAtIso) > UNCLAIMED_LIMIT_MS;
}

/** Call once at startup, before sign-in, so the scan time and position are those of the tap. */
export function captureTagFromUrl() {
  const code = extractTagCode(window.location.href);
  if (!code) return;
  const url = new URL(window.location.href);
  url.searchParams.delete(TAG_PARAM);
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  queueScan(code, 'link', null);
}

// ---------------------------------------------------------------------------
// Web NFC (Chrome on Android only)
// ---------------------------------------------------------------------------
interface NdefRecord {
  recordType: string;
  data?: DataView;
}
interface NdefReader extends EventTarget {
  scan(options?: { signal?: AbortSignal }): Promise<void>;
  write(
    message: { records: { recordType: string; data: string }[] },
    options?: { signal?: AbortSignal },
  ): Promise<void>;
}

function createReader(): NdefReader | null {
  const Ctor = (window as unknown as { NDEFReader?: new () => NdefReader }).NDEFReader;
  return Ctor ? new Ctor() : null;
}

export function canUseWebNfc(): boolean {
  return 'NDEFReader' in window;
}

/** Must be called from a tap. Reports null for a tag that is not one of ours. */
export async function listenForTags(
  onTag: (code: string | null) => void,
  signal: AbortSignal,
): Promise<void> {
  const reader = createReader();
  if (!reader) throw new Error('Web NFC is not available');
  reader.addEventListener(
    'reading',
    (event) => {
      const { records } = (event as Event & { message: { records: NdefRecord[] } }).message;
      const codes = records
        .filter((r) => r.recordType === 'url' && r.data)
        .map((r) => extractTagCode(new TextDecoder().decode(r.data)));
      onTag(codes.find((c) => c !== null) ?? null);
    },
    { signal },
  );
  reader.addEventListener('readingerror', () => onTag(null), { signal });
  await reader.scan({ signal });
}

export async function writeTag(code: string, signal: AbortSignal): Promise<void> {
  const reader = createReader();
  if (!reader) throw new Error('Web NFC is not available');
  await reader.write({ records: [{ recordType: 'url', data: tagUrl(code) }] }, { signal });
}
