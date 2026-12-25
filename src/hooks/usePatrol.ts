import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Timestamp,
  collection,
  doc,
  DocumentData,
  getDoc,
  getDocFromServer,
  limit,
  onSnapshot,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  Checkpoint,
  CheckpointScan,
  GpsFix,
  QueuedScan,
  ShiftSpan,
  getScanQueue,
  isUnclaimedTooLong,
  isWaitingForGps,
  removeQueuedScan,
  shiftAt,
  shouldRecordPoint,
  subscribeScanQueue,
  toFix,
  ubDateStr,
  updateQueuedScan,
} from '../lib/patrol';

const DAY_MS = 24 * 3600 * 1000;

export type PatrolNotice =
  | { kind: 'saved'; checkpointName: string }
  | { kind: 'unknownTag' }
  | { kind: 'expired' };

export type TrackState = 'offShift' | 'needsPermission' | 'on' | 'blocked';

export function toCheckpoint(snap: QueryDocumentSnapshot<DocumentData>): Checkpoint {
  const d = snap.data();
  return {
    id: snap.id,
    name: String(d.name ?? ''),
    locationId: String(d.locationId ?? ''),
    lat: Number(d.lat),
    lng: Number(d.lng),
    radiusMeters: Number(d.radiusMeters),
    active: d.active === true,
  };
}

export function toScan(snap: QueryDocumentSnapshot<DocumentData>): CheckpointScan {
  const d = snap.data();
  return {
    id: snap.id,
    userId: String(d.userId ?? ''),
    employeeName: String(d.employeeName ?? ''),
    checkpointId: String(d.checkpointId ?? ''),
    checkpointName: String(d.checkpointName ?? ''),
    locationId: String(d.locationId ?? ''),
    workDate: String(d.workDate ?? ''),
    attendanceId: typeof d.attendanceId === 'string' ? d.attendanceId : null,
    scannedAtIso: String(d.scannedAtIso ?? ''),
    receivedAtIso: d.createdAt instanceof Timestamp ? d.createdAt.toDate().toISOString() : null,
    method: d.method === 'nfc' ? 'nfc' : 'link',
    gps:
      typeof d.lat === 'number' && typeof d.lng === 'number'
        ? { lat: d.lat, lng: d.lng, accuracyMeters: Number(d.accuracyMeters ?? 0) }
        : null,
  };
}

/** Sends one queued scan. Throws when it should stay on the phone and be retried. */
async function sendScan(
  scan: QueuedScan,
  uid: string,
  employeeName: string,
  shifts: ShiftSpan[],
): Promise<PatrolNotice> {
  const tag = await getDocFromServer(doc(db, 'checkpointTags', scan.code));
  if (!tag.exists()) return { kind: 'unknownTag' };
  const checkpointId = String(tag.data().checkpointId);
  const checkpoint = await getDocFromServer(doc(db, 'checkpoints', checkpointId));
  if (!checkpoint.exists() || checkpoint.data().active !== true) return { kind: 'unknownTag' };

  const { name, locationId } = checkpoint.data();
  const scannedMs = Date.parse(scan.scannedAtIso);
  const shift = shiftAt(shifts, scannedMs);
  const ref = doc(db, 'checkpointScans', scan.id);
  try {
    await setDoc(ref, {
      userId: uid,
      employeeName: employeeName.slice(0, 100),
      checkpointId,
      checkpointName: name,
      locationId,
      tagCode: scan.code,
      workDate: shift?.workDate ?? ubDateStr(scannedMs),
      scannedAtIso: scan.scannedAtIso,
      method: scan.method,
      ...(shift ? { attendanceId: shift.id } : {}),
      ...(scan.gps ?? {}),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Scans cannot be overwritten, so a retry after a lost reply is refused. That one is saved.
    const saved = await getDoc(ref).catch(() => null);
    if (!saved?.exists()) throw err;
  }
  return { kind: 'saved', checkpointName: String(name) };
}

export function usePatrol(
  uid: string | null,
  employeeName: string,
  liveDataEpoch: number,
  recoverLiveData: (err: unknown, epoch: number) => boolean,
) {
  const queue = useSyncExternalStore(subscribeScanQueue, getScanQueue);
  const [tick, setTick] = useState(0);
  const [shifts, setShifts] = useState<ShiftSpan[] | null>(null);
  const [notice, setNotice] = useState<PatrolNotice | null>(null);
  const [permission, setPermission] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [lastPointIso, setLastPointIso] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const today = ubDateStr(Date.now());

  useEffect(() => {
    if (!uid) return;
    const bump = () => setTick((n) => n + 1);
    const id = window.setInterval(bump, 10 * 1000);
    window.addEventListener('online', bump);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', bump);
    };
  }, [uid]);

  // Own shifts of the last three days, so a late-sent scan still lands on the right one.
  useEffect(() => {
    if (!uid) {
      setShifts(null);
      setNotice(null);
      setLastPointIso(null);
      return;
    }
    const midnight = Date.parse(`${today}T00:00:00Z`);
    const days = [0, 1, 2].map((n) => new Date(midnight - n * DAY_MS).toISOString().slice(0, 10));
    return onSnapshot(
      query(
        collection(db, 'attendance'),
        where('userId', '==', uid),
        where('workDate', 'in', days),
        limit(50),
      ),
      (snap) =>
        setShifts(
          snap.docs.map((s) => ({
            id: s.id,
            workDate: String(s.data().workDate),
            clockInIso: String(s.data().clockInIso),
            clockOutIso: typeof s.data().clockOutIso === 'string' ? s.data().clockOutIso : null,
          })),
        ),
      (err) => {
        if (!recoverLiveData(err, liveDataEpoch)) console.error('Patrol shifts:', err);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, today, liveDataEpoch]);

  // Send whatever this phone has read. Failures stay queued for the next tick.
  useEffect(() => {
    if (!uid || !shifts || sendingRef.current || !navigator.onLine) return;
    const now = Date.now();
    const ready = queue.filter(
      (s) => (s.uid === null || s.uid === uid) && !isWaitingForGps(s, now),
    );
    if (ready.length === 0) return;
    sendingRef.current = true;
    void (async () => {
      for (const scan of ready) {
        if (isUnclaimedTooLong(scan, now)) {
          removeQueuedScan(scan.id);
          setNotice({ kind: 'expired' });
          continue;
        }
        if (scan.uid === null) updateQueuedScan(scan.id, { uid });
        try {
          const result = await sendScan(scan, uid, employeeName, shifts);
          removeQueuedScan(scan.id);
          setNotice(result);
        } catch (err) {
          console.error('Patrol scan not sent yet:', err);
        }
      }
      sendingRef.current = false;
    })();
  }, [uid, employeeName, shifts, queue, tick]);

  // GPS points, only during a shift. The browser stops these when the phone locks.
  const openShift = shifts
    ? shiftAt(shifts.filter((s) => !s.clockOutIso), Date.now())
    : null;
  const shiftId = openShift?.id ?? null;
  const shiftDate = openShift?.workDate ?? null;

  useEffect(() => {
    let status: PermissionStatus | null = null;
    const read = () => {
      if (status) setPermission(status.state === 'prompt' ? 'unknown' : status.state);
    };
    void navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((s) => {
        status = s;
        read();
        s.addEventListener('change', read);
      })
      .catch(() => undefined);
    return () => status?.removeEventListener('change', read);
  }, []);

  useEffect(() => {
    if (!uid || !shiftId || !shiftDate || permission !== 'granted') return;
    let last: (GpsFix & { at: number }) | null = null;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const next = { ...toFix(pos), at: Date.now() };
        if (!shouldRecordPoint(last, next)) return;
        last = next;
        const recordedAtIso = new Date(next.at).toISOString();
        setDoc(doc(db, 'trackPoints', `trk-${uid}-${next.at}`), {
          userId: uid,
          attendanceId: shiftId,
          workDate: shiftDate,
          lat: next.lat,
          lng: next.lng,
          accuracyMeters: next.accuracyMeters,
          recordedAtIso,
          createdAt: serverTimestamp(),
        })
          .then(() => setLastPointIso(recordedAtIso))
          .catch((err) => console.error('Track point not saved:', err));
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) setPermission('denied');
      },
      { enableHighAccuracy: true, maximumAge: 10000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [uid, shiftId, shiftDate, permission]);

  const allowGps = () => {
    navigator.geolocation?.getCurrentPosition(
      () => setPermission('granted'),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) setPermission('denied');
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const trackState: TrackState = !shiftId
    ? 'offShift'
    : permission === 'granted'
    ? 'on'
    : permission === 'denied'
    ? 'blocked'
    : 'needsPermission';

  return {
    workDate: shiftDate ?? today,
    onShift: shiftId !== null,
    pending: uid ? queue.filter((s) => s.uid === null || s.uid === uid).length : 0,
    unclaimed: queue.some((s) => s.uid === null && !isUnclaimedTooLong(s, Date.now())),
    notice,
    clearNotice: () => setNotice(null),
    trackState,
    lastPointIso,
    allowGps,
  };
}

export type PatrolStatus = ReturnType<typeof usePatrol>;
