import {
  Bytes,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QuerySnapshot,
} from 'firebase/firestore';
import { AUDIO_RETENTION_DAYS, checkinId } from './checkins';
import { db } from './firebase';

export interface Checkin {
  id: string;
  userId: string;
  employeeName: string;
  attendanceId: string;
  kind: 'ok' | 'help';
  slotMs: number | null;
  receivedMs: number;
  lat: number | null;
  lng: number | null;
  hasAudio: boolean;
  handledByName: string | null;
}

export interface Position {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

const millis = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : null);

function toCheckins(snap: QuerySnapshot): Checkin[] {
  // Writes the server has not confirmed must not look like received check-ins.
  const confirmed = snap.docs.filter((docSnap) => !docSnap.metadata.hasPendingWrites);
  return confirmed.map((docSnap) => {
    const d = docSnap.data();
    return {
      id: docSnap.id,
      userId: String(d.userId ?? ''),
      employeeName: String(d.employeeName ?? ''),
      attendanceId: String(d.attendanceId ?? ''),
      kind: d.kind === 'help' ? 'help' : 'ok',
      slotMs: millis(d.slotAt),
      receivedMs: millis(d.createdAt) ?? 0,
      lat: typeof d.lat === 'number' ? d.lat : null,
      lng: typeof d.lng === 'number' ? d.lng : null,
      hasAudio: Boolean(d.hasAudio),
      handledByName: typeof d.handledByName === 'string' ? d.handledByName : null,
    };
  });
}

export function watchOwnCheckins(
  userId: string,
  attendanceId: string,
  onData: (checkins: Checkin[]) => void,
  onError: (err: unknown) => void,
): () => void {
  return onSnapshot(
    query(
      collection(db, 'checkins'),
      where('userId', '==', userId),
      where('attendanceId', '==', attendanceId),
    ),
    { includeMetadataChanges: true },
    (snap) => onData(toCheckins(snap)),
    onError,
  );
}

export function watchCheckinsSince(
  sinceMs: number,
  onData: (checkins: Checkin[]) => void,
  onError: (err: unknown) => void,
): () => void {
  return onSnapshot(
    query(collection(db, 'checkins'), where('createdAt', '>=', Timestamp.fromMillis(sinceMs))),
    { includeMetadataChanges: true },
    (snap) => onData(toCheckins(snap)),
    onError,
  );
}

export async function sendCheckin(params: {
  userId: string;
  employeeName: string;
  attendanceId: string;
  /** null sends a call for help. */
  slotMs: number | null;
  position: Position | null;
  audio: Blob | null;
}): Promise<void> {
  const { userId, attendanceId, slotMs, position, audio } = params;
  const id =
    slotMs === null ? `${attendanceId}_help_${Date.now()}` : checkinId(attendanceId, slotMs);
  const batch = writeBatch(db);
  batch.set(doc(db, 'checkins', id), {
    userId,
    employeeName: params.employeeName.slice(0, 100),
    attendanceId,
    kind: slotMs === null ? 'help' : 'ok',
    ...(slotMs === null ? {} : { slotAt: Timestamp.fromMillis(slotMs) }),
    ...(position ?? {}),
    hasAudio: audio !== null,
    createdAt: serverTimestamp(),
  });
  if (audio) {
    batch.set(doc(db, 'checkinAudio', id), {
      userId,
      mimeType: audio.type.slice(0, 60),
      data: Bytes.fromUint8Array(new Uint8Array(await audio.arrayBuffer())),
      createdAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

/** Returns null when the recording has been deleted. */
export async function loadRecording(id: string): Promise<Blob | null> {
  const snap = await getDoc(doc(db, 'checkinAudio', id));
  if (!snap.exists()) return null;
  const d = snap.data();
  return new Blob([(d.data as Bytes).toUint8Array() as BlobPart], { type: String(d.mimeType) });
}

export async function markHandled(id: string, uid: string, name: string): Promise<void> {
  await updateDoc(doc(db, 'checkins', id), {
    handledBy: uid,
    handledByName: name.slice(0, 100),
    handledAt: serverTimestamp(),
  });
}

/** Deletes recordings past the retention period promised in the consent text. */
export async function deleteExpiredRecordings(): Promise<void> {
  const cutoff = Timestamp.fromMillis(Date.now() - AUDIO_RETENTION_DAYS * 24 * 3600 * 1000);
  const refs = await getDocs(
    query(collection(db, 'checkinAudio'), where('createdAt', '<', cutoff), limit(20)),
  );
  await Promise.all(refs.docs.map((d) => deleteDoc(d.ref)));
}

export async function hasRecordingConsent(userId: string): Promise<boolean> {
  return (await getDoc(doc(db, 'recordingConsents', userId))).exists();
}

export async function saveRecordingConsent(userId: string, agreed: boolean): Promise<void> {
  const ref = doc(db, 'recordingConsents', userId);
  if (agreed) {
    await setDoc(ref, { userId, textVersion: 1, agreedAt: serverTimestamp() });
  } else {
    await deleteDoc(ref);
  }
}
