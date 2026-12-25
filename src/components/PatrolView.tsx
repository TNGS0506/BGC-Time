import { useEffect, useRef, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { CheckCircle2, Circle, MapPin, Nfc } from 'lucide-react';
import { Employee, Locale, WorkLocation, formatUbTime } from '../data/timelyData';
import { PatrolStatus, toCheckpoint, toScan } from '../hooks/usePatrol';
import { db } from '../lib/firebase';
import {
  Checkpoint,
  CheckpointScan,
  canUseWebNfc,
  listenForTags,
  queueScan,
} from '../lib/patrol';

interface PatrolViewProps {
  locale: Locale;
  employee: Employee;
  userId: string;
  locations: WorkLocation[];
  patrol: PatrolStatus;
  liveDataEpoch: number;
  recoverLiveData: (err: unknown, epoch: number) => boolean;
}

export function PatrolView({
  locale,
  employee,
  userId,
  locations,
  patrol,
  liveDataEpoch,
  recoverLiveData,
}: PatrolViewProps) {
  const mn = locale === 'mn';
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [scans, setScans] = useState<CheckpointScan[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const { workDate, trackState } = patrol;

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    setLoadFailed(false);
    const onError = (err: unknown) => {
      if (recoverLiveData(err, liveDataEpoch)) return;
      console.error('Patrol list:', err);
      setLoadFailed(true);
    };
    const unsubs = [
      onSnapshot(
        query(collection(db, 'checkpoints'), where('active', '==', true), limit(500)),
        (snap) => setCheckpoints(snap.docs.map(toCheckpoint)),
        onError,
      ),
      onSnapshot(
        query(
          collection(db, 'checkpointScans'),
          where('userId', '==', userId),
          where('workDate', '==', workDate),
          limit(500),
        ),
        (snap) => setScans(snap.docs.map(toScan)),
        onError,
      ),
    ];
    return () => unsubs.forEach((fn) => fn());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, workDate, liveDataEpoch]);

  const siteIds = employee.workLocationIds ?? [];
  const mine = checkpoints
    .filter((c) => siteIds.length === 0 || siteIds.includes(c.locationId))
    .sort((a, b) => a.locationId.localeCompare(b.locationId) || a.name.localeCompare(b.name));
  const lastScan = new Map<string, string>();
  for (const s of scans) {
    if (s.scannedAtIso > (lastScan.get(s.checkpointId) ?? '')) {
      lastScan.set(s.checkpointId, s.scannedAtIso);
    }
  }
  const doneCount = mine.filter((c) => lastScan.has(c.id)).length;

  const startReading = async () => {
    const abort = new AbortController();
    abortRef.current = abort;
    setMessage(null);
    try {
      await listenForTags((code) => {
        if (!code) {
          setMessage({
            text: mn ? 'Энэ шошгыг уншиж чадсангүй. Дахин ойртуулна уу.' : 'Could not read this tag. Hold the phone to it again.',
            error: true,
          });
          return;
        }
        navigator.vibrate?.(200);
        setMessage(
          queueScan(code, 'nfc', userId)
            ? { text: mn ? 'Шошго уншигдлаа.' : 'Tag read.', error: false }
            : { text: mn ? 'Энэ цэгийг саяхан бүртгэсэн.' : 'You just registered this checkpoint.', error: false },
        );
      }, abort.signal);
      setListening(true);
    } catch (err) {
      console.error('NFC:', err);
      setMessage({
        text: mn ? 'NFC асаагүй эсвэл зөвшөөрөөгүй байна. Утасныхаа тохиргоог шалгана уу.' : 'NFC is off or not allowed. Check your phone settings.',
        error: true,
      });
    }
  };

  const track = {
    offShift: {
      text: mn ? 'Ажил эхэлсний дараа байршлыг бүртгэнэ.' : 'Your route is recorded only after you clock in.',
      cls: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200',
    },
    needsPermission: {
      text: mn ? 'Явсан замыг бүртгэхийн тулд GPS зөвшөөрнө үү.' : 'Allow GPS so your route can be recorded.',
      cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-100',
    },
    on: {
      text: mn
        ? 'Явсан замыг бүртгэж байна. Утас түгжигдэх эсвэл апп хаагдахад бүртгэл зогсоно.'
        : 'Recording your route. It stops when the phone locks or the app is closed.',
      cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100',
    },
    blocked: {
      text: mn ? 'GPS хориотой байна. Хөтчийн тохиргооноос зөвшөөрнө үү.' : 'GPS is blocked. Allow it in your browser settings.',
      cls: 'bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100',
    },
  }[trackState];

  return (
    <div className="max-w-2xl mx-auto space-y-5 text-lg">
      {canUseWebNfc() ? (
        <button
          type="button"
          onClick={() => void startReading()}
          disabled={listening}
          className={`w-full min-h-36 rounded-2xl flex flex-col items-center justify-center gap-3 px-5 text-center text-2xl font-semibold text-white ${
            listening ? 'bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'
          }`}
        >
          <Nfc className="w-12 h-12" />
          {listening
            ? mn ? 'Утсаа шошгонд ойртуулна уу' : 'Hold the phone to the tag'
            : mn ? 'NFC шошго унших' : 'Read NFC tag'}
        </button>
      ) : (
        <div className="rounded-2xl bg-blue-600 text-white p-6 flex items-center gap-4 text-xl font-semibold">
          <Nfc className="w-12 h-12 shrink-0" />
          {mn
            ? 'Утсаа шошгонд ойртуулж, гарч ирсэн мэдэгдэл дээр дарна уу.'
            : 'Hold the phone to the tag, then tap the message that appears.'}
        </div>
      )}

      {message && (
        <div
          role="status"
          className={`rounded-xl px-5 py-4 font-medium ${
            message.error
              ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100'
              : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100'
          }`}
        >
          {message.text}
        </div>
      )}

      <div className={`rounded-xl px-5 py-4 ${track.cls}`}>
        <div className="flex items-start gap-3">
          <MapPin className="w-6 h-6 shrink-0 mt-0.5" />
          <span>
            {track.text}
            {patrol.lastPointIso && (
              <> {mn ? 'Сүүлд' : 'Last'}: {formatUbTime(patrol.lastPointIso)}</>
            )}
          </span>
        </div>
        {trackState === 'needsPermission' && (
          <button
            type="button"
            onClick={patrol.allowGps}
            className="mt-3 w-full h-14 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold"
          >
            {mn ? 'GPS зөвшөөрөх' : 'Allow GPS'}
          </button>
        )}
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-xl font-semibold">{mn ? 'Шалгах цэгүүд' : 'Checkpoints'}</h2>
          <span className="font-mono-num font-semibold">{doneCount} / {mine.length}</span>
        </div>
        {loadFailed ? (
          <p className="px-5 py-6 text-rose-700 dark:text-rose-300">
            {mn ? 'Шалгах цэгүүдийг ачаалж чадсангүй.' : 'Checkpoints could not be loaded.'}
          </p>
        ) : mine.length === 0 ? (
          <p className="px-5 py-6 text-slate-600 dark:text-slate-300">
            {mn ? 'Менежер шалгах цэг нэмээгүй байна.' : 'Your manager has not added any checkpoints yet.'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {mine.map((c) => {
              const at = lastScan.get(c.id);
              return (
                <li key={c.id} className="px-5 py-4 flex items-center gap-4">
                  {at ? (
                    <CheckCircle2 className="w-7 h-7 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Circle className="w-7 h-7 shrink-0 text-slate-400" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{c.name}</div>
                    <div className="text-base text-slate-600 dark:text-slate-300">
                      {locations.find((l) => l.id === c.locationId)?.name ?? '—'}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono-num font-semibold">
                    {at ? formatUbTime(at) : mn ? 'Уншаагүй' : 'Not yet'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
