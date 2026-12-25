import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Mic, Send, Siren } from 'lucide-react';
import { AttendanceRecord, Locale, ShiftTemplate, formatUbTime } from '../data/timelyData';
import {
  AUDIO_RETENTION_DAYS,
  CheckinState,
  MAX_RECORDING_MS,
  currentSlot,
  nextSlot,
  slotState,
} from '../lib/checkins';
import {
  Checkin,
  hasRecordingConsent,
  saveRecordingConsent,
  sendCheckin,
  watchOwnCheckins,
} from '../lib/checkinStore';
import { Recording, playAlertSound, readPosition, startRecording } from '../lib/recorder';
import { showBrowserNotification } from '../lib/shiftNotifications';

interface GuardCheckinProps {
  locale: Locale;
  userId: string;
  employeeName: string;
  orgName: string;
  record: AttendanceRecord;
  shift: ShiftTemplate | null;
  /** Refreshes the sign-in after the phone has been asleep. */
  keepSignedIn: () => Promise<void>;
  onLoadError: (err: unknown) => void;
}

const DECLINED_KEY = 'bgc_time_recording_declined';

type Consent = 'loading' | 'ask' | 'agreed' | 'declined';

const hour = (ms: number) => formatUbTime(new Date(ms).toISOString());

export function GuardCheckin({
  locale,
  userId,
  employeeName,
  orgName,
  record,
  shift,
  keepSignedIn,
  onLoadError,
}: GuardCheckinProps) {
  const mn = locale === 'mn';
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [checkins, setCheckins] = useState<Checkin[] | null>(null);
  const [consent, setConsent] = useState<Consent>('loading');
  const [recording, setRecording] = useState<{ startedMs: number } | null>(null);
  const [unsent, setUnsent] = useState<{ audio: Blob | null; slotMs: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmHelp, setConfirmHelp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeRecording = useRef<Recording | null>(null);
  const mounted = useRef(true);
  const alertedSlot = useRef<number | null>(null);

  useEffect(() => {
    mounted.current = true;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      mounted.current = false;
      window.clearInterval(id);
      activeRecording.current?.stop();
    };
  }, []);

  useEffect(
    () => watchOwnCheckins(userId, record.id, setCheckins, onLoadError),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, record.id],
  );

  useEffect(() => {
    let cancelled = false;
    hasRecordingConsent(userId)
      .then((agreed) => {
        if (cancelled) return;
        const declined = localStorage.getItem(DECLINED_KEY) === userId;
        setConsent(agreed ? 'agreed' : declined ? 'declined' : 'ask');
      })
      .catch(() => !cancelled && setConsent('ask'));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const times = { clockInMs: Date.parse(record.clockInUtc), workDate: record.workDate, shift };
  const slot = currentSlot(times, nowMs);
  const answer = checkins?.find((c) => c.slotMs !== null && c.slotMs === slot) ?? null;
  const state: CheckinState | null =
    slot === null || checkins === null ? null : slotState(slot, answer?.receivedMs ?? null, nowMs);
  const mustAnswer = state === 'due' || state === 'overdue' || state === 'missed';
  // A slow send can still arrive after the timeout, and an old hour can no longer be answered.
  const retry =
    unsent && (unsent.slotMs === null || (unsent.slotMs === slot && !answer)) ? unsent : null;
  const lastHelp = checkins?.filter((c) => c.kind === 'help').at(-1) ?? null;

  useEffect(() => {
    if (!mustAnswer || slot === null || alertedSlot.current === slot) return;
    alertedSlot.current = slot;
    playAlertSound();
    navigator.vibrate?.([400, 200, 400]);
    void showBrowserNotification(
      mn ? 'Цагийн мэдээ өгөх цаг боллоо' : 'Time for your hourly check-in',
      mn ? 'Аппыг нээж, бүх зүйл хэвийн эсэхийг хэлнэ үү.' : 'Open the app and say that all is well.',
      `bgc-checkin-${slot}`,
    );
  }, [mustAnswer, slot, mn]);

  const send = async (audio: Blob | null, slotMs: number | null) => {
    setBusy(true);
    setError(null);
    try {
      // Without a connection Firestore waits forever, which would look like success.
      if (!navigator.onLine) throw new Error('offline');
      const position = await readPosition();
      await keepSignedIn();
      await Promise.race([
        sendCheckin({ userId, employeeName, attendanceId: record.id, slotMs, position, audio }),
        new Promise((_, reject) => window.setTimeout(() => reject(new Error('timeout')), 20000)),
      ]);
      setUnsent(null);
    } catch {
      setUnsent({ audio, slotMs });
      setError(
        mn
          ? 'Илгээгдсэнгүй. Интернетээ шалгаад дахин илгээнэ үү. Яаралтай бол утсаар залгана уу.'
          : 'Not sent. Check your connection and send again. If it is urgent, make a phone call.',
      );
    } finally {
      setBusy(false);
    }
  };

  const answerSlot = async () => {
    // The hour is fixed when recording starts, so a slow send still counts for it.
    const slotMs = slot;
    if (consent !== 'agreed') {
      await send(null, slotMs);
      return;
    }
    setBusy(true);
    setError(null);
    let audio: Blob | null = null;
    try {
      const active = await startRecording();
      activeRecording.current = active;
      setRecording({ startedMs: Date.now() });
      setBusy(false);
      const timer = window.setTimeout(active.stop, MAX_RECORDING_MS);
      audio = await active.result;
      window.clearTimeout(timer);
    } catch {
      // No microphone: the check-in is still sent, and shows as having no recording.
    }
    activeRecording.current = null;
    if (!mounted.current) return;
    setRecording(null);
    await send(audio, slotMs);
  };

  const callForHelp = async () => {
    setConfirmHelp(false);
    // Send the alarm first. A recording must never delay it.
    await send(null, null);
  };

  const agree = async (agreed: boolean) => {
    setError(null);
    try {
      await keepSignedIn();
      await saveRecordingConsent(userId, agreed);
      if (!agreed) localStorage.setItem(DECLINED_KEY, userId);
      setConsent(agreed ? 'agreed' : 'declined');
    } catch {
      setError(mn ? 'Хадгалж чадсангүй. Дахин оролдоно уу.' : 'Could not save. Please try again.');
    }
  };

  const secondsLeft = recording
    ? Math.max(0, Math.ceil((recording.startedMs + MAX_RECORDING_MS - nowMs) / 1000))
    : 0;

  return (
    <section
      aria-labelledby="checkin-title"
      className={`rounded-2xl border-2 p-6 space-y-4 bg-white dark:bg-slate-900 ${
        state === 'missed' || state === 'overdue'
          ? 'border-rose-500'
          : mustAnswer
          ? 'border-blue-600'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      <h2 id="checkin-title" className="text-xl font-bold text-slate-900 dark:text-white">
        {mn ? 'Цагийн мэдээ' : 'Hourly check-in'}
      </h2>

      {consent === 'ask' && (
        <div className="space-y-4 text-lg text-slate-800 dark:text-slate-100">
          <p>
            {mn
              ? `${orgName} таны аюулгүй байдлыг шалгах зорилгоор цаг тутмын мэдээний үеэр таны дуу хоолойг бичнэ. Бичлэгтэй хамт цаг болон байршил хадгалагдана.`
              : `${orgName} records your voice during the hourly check-in to make sure you are safe. The time and your location are saved with it.`}
          </p>
          <ul className="list-disc pl-6 space-y-1">
            <li>
              {mn
                ? 'Зөвхөн админ, менежер сонсоно.'
                : 'Only admins and managers can listen.'}
            </li>
            <li>
              {mn
                ? `Бичлэгийг ${AUDIO_RETENTION_DAYS} хоногийн дараа устгана.`
                : `Recordings are deleted after ${AUDIO_RETENTION_DAYS} days.`}
            </li>
            <li>
              {mn
                ? 'Бичлэг Google компанийн Firebase үйлчилгээнд, гадаад улсад хадгалагдаж болно.'
                : 'Recordings are stored in Google Firebase, which may be outside Mongolia.'}
            </li>
            <li>
              {mn
                ? 'Та зөвшөөрлөө хүссэн үедээ цуцалж болно. Зөвшөөрөхгүй бол дуу бичихгүйгээр мэдээ өгнө.'
                : 'You can withdraw at any time. If you do not agree, you check in without a recording.'}
            </li>
          </ul>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              onClick={() => void agree(true)}
              className="min-h-14 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-lg font-semibold"
            >
              {mn ? 'Зөвшөөрч байна' : 'I agree'}
            </button>
            <button
              onClick={() => {
                localStorage.setItem(DECLINED_KEY, userId);
                setConsent('declined');
              }}
              className="min-h-14 rounded-xl border-2 border-slate-300 dark:border-slate-600 text-lg font-semibold"
            >
              {mn ? 'Дуу бичихгүй' : 'No recording'}
            </button>
          </div>
        </div>
      )}

      {(consent === 'agreed' || consent === 'declined') && (
        <>
          {recording ? (
            <button
              onClick={() => activeRecording.current?.stop()}
              className="w-full min-h-24 px-4 rounded-2xl bg-rose-600 text-white text-2xl font-bold flex items-center justify-center gap-3"
            >
              <Send className="w-8 h-8" aria-hidden />
              {mn ? `Дуусгаад илгээх (${secondsLeft})` : `Finish and send (${secondsLeft})`}
            </button>
          ) : retry ? (
            <button
              onClick={() => void send(retry.audio, retry.slotMs)}
              disabled={busy}
              className="w-full min-h-24 px-4 rounded-2xl bg-blue-600 disabled:opacity-60 text-white text-2xl font-bold flex items-center justify-center gap-3"
            >
              <Send className="w-8 h-8" aria-hidden />
              {busy ? (mn ? 'Илгээж байна...' : 'Sending...') : mn ? 'Дахин илгээх' : 'Send again'}
            </button>
          ) : mustAnswer ? (
            <button
              onClick={() => void answerSlot()}
              disabled={busy}
              className="w-full min-h-24 px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-2xl font-bold flex items-center justify-center gap-3"
            >
              {consent === 'agreed' ? (
                <Mic className="w-8 h-8" aria-hidden />
              ) : (
                <CheckCircle2 className="w-8 h-8" aria-hidden />
              )}
              {busy
                ? mn
                  ? 'Илгээж байна...'
                  : 'Sending...'
                : mn
                ? 'Бүх зүйл хэвийн'
                : 'All is well'}
            </button>
          ) : null}

          <p role="status" className="text-lg text-slate-700 dark:text-slate-200">
            {recording
              ? mn
                ? '«Бүх зүйл хэвийн» гэж хэлээд товчийг дарна уу.'
                : 'Say “All is well”, then press the button.'
              : mustAnswer && slot !== null
              ? state === 'due'
                ? mn
                  ? `${hour(slot)} цагийн мэдээгээ өгнө үү.`
                  : `Your ${hour(slot)} check-in is due.`
                : mn
                ? `${hour(slot)} цагийн мэдээ хоцорсон байна. Одоо өгнө үү.`
                : `Your ${hour(slot)} check-in is late. Please send it now.`
              : `${answer ? (mn ? 'Мэдээ хүлээн авлаа. ' : 'Check-in received. ') : ''}${
                  mn
                    ? `Дараагийн мэдээ: ${hour(nextSlot(times, nowMs))}`
                    : `Next check-in: ${hour(nextSlot(times, nowMs))}`
                }`}
          </p>
        </>
      )}

      {error && (retry || !unsent) && (
        <p role="alert" className="text-lg font-medium text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}

      {!recording &&
        (confirmHelp ? (
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => void callForHelp()}
              className="min-h-16 rounded-xl bg-rose-600 text-white text-lg font-bold"
            >
              {mn ? 'Тийм, тусламж хэрэгтэй' : 'Yes, send for help'}
            </button>
            <button
              onClick={() => setConfirmHelp(false)}
              className="min-h-16 rounded-xl border-2 border-slate-300 dark:border-slate-600 text-lg font-semibold"
            >
              {mn ? 'Болих' : 'Cancel'}
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmHelp(true)}
            disabled={busy}
            className="w-full min-h-16 rounded-xl border-2 border-rose-600 text-rose-700 dark:text-rose-300 text-lg font-bold flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Siren className="w-6 h-6" aria-hidden />
            {mn ? 'Тусламж хэрэгтэй' : 'I need help'}
          </button>
        ))}

      {lastHelp && (
        <p role="status" className="text-lg font-semibold text-rose-700 dark:text-rose-300">
          {lastHelp.handledByName
            ? mn
              ? `${lastHelp.handledByName} таны дуудлагыг хүлээн авсан.`
              : `${lastHelp.handledByName} has seen your call for help.`
            : mn
            ? 'Тусламжийн дуудлага илгээгдсэн. Хараахан хэн ч хараагүй байна. Утсаар бас залгана уу.'
            : 'Call for help sent. Nobody has seen it yet, so please also make a phone call.'}
        </p>
      )}

      {consent === 'agreed' && !recording && (
        <button
          onClick={() => void agree(false)}
          className="text-base underline text-slate-500 dark:text-slate-400"
        >
          {mn ? 'Дуу бичих зөвшөөрлөө цуцлах' : 'Withdraw recording consent'}
        </button>
      )}
    </section>
  );
}
