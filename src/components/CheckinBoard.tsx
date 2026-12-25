import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot, query, Timestamp, where } from 'firebase/firestore';
import { MapPin, Phone, Play, Siren } from 'lucide-react';
import {
  Employee,
  Locale,
  ShiftTemplate,
  WorkRequest,
  formatUbTime,
} from '../data/timelyData';
import {
  CheckinState,
  CheckinTimes,
  GUARD_DEPARTMENT,
  MAX_SHIFT_MS,
  checkinId,
  openedSlots,
  slotState,
} from '../lib/checkins';
import {
  Checkin,
  deleteExpiredRecordings,
  loadRecording,
  markHandled,
  watchCheckinsSince,
} from '../lib/checkinStore';
import { db } from '../lib/firebase';
import { playAlertSound } from '../lib/recorder';
import { findShift, shiftBounds, shiftWorkDate } from '../lib/shifts';

const DAY_MS = 24 * 3600 * 1000;

interface OpenAttendance {
  id: string;
  userId: string;
  workDate: string;
  clockInMs: number;
  clockedOut: boolean;
  locationName: string;
}

interface GuardRow {
  attendance: OpenAttendance;
  employee: Employee;
  slots: { slotMs: number; state: CheckinState; checkin: Checkin | null }[];
}

export interface CheckinBoardData {
  loading: boolean;
  failed: boolean;
  guards: GuardRow[];
  notClockedIn: { employee: Employee; shift: ShiftTemplate }[];
  helpCalls: Checkin[];
  /** Guards not heard from since a missed check-in, with the latest hour they missed. */
  missed: { guard: GuardRow; slotMs: number }[];
  phoneOf: (userId: string) => string;
  handle: (id: string, uid: string, name: string) => Promise<void>;
}

const hour = (ms: number) => formatUbTime(new Date(ms).toISOString());

export function useCheckinBoard({
  enabled,
  employees,
  requests,
  shifts,
  graceMinutes,
}: {
  enabled: boolean;
  employees: Employee[];
  requests: WorkRequest[];
  shifts: ShiftTemplate[];
  graceMinutes: number;
}): CheckinBoardData {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [checkins, setCheckins] = useState<Checkin[] | null>(null);
  const [attendance, setAttendance] = useState<OpenAttendance[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    setFailed(false);
    const onError = () => setFailed(true);
    const since = Date.now() - DAY_MS;
    const unsubs = [
      watchCheckinsSince(since, setCheckins, onError),
      onSnapshot(
        query(collection(db, 'attendance'), where('createdAt', '>=', Timestamp.fromMillis(since))),
        (snap) =>
          setAttendance(
            snap.docs.map((docSnap) => {
              const d = docSnap.data();
              return {
                id: docSnap.id,
                userId: String(d.userId ?? ''),
                workDate: String(d.workDate ?? ''),
                clockInMs: Date.parse(String(d.clockInIso ?? '')),
                clockedOut: typeof d.clockOutIso === 'string',
                locationName: String(d.locationName ?? ''),
              };
            }),
          ),
        onError,
      ),
    ];
    // Without a server, old recordings are removed whenever a manager uses the app.
    void deleteExpiredRecordings().catch(() => undefined);
    const timer = window.setInterval(() => setNowMs(Date.now()), 10 * 1000);
    return () => {
      unsubs.forEach((unsub) => unsub());
      window.clearInterval(timer);
      setCheckins(null);
      setAttendance(null);
    };
  }, [enabled]);

  const board = useMemo(() => {
    const byId = new Map((checkins ?? []).map((c) => [c.id, c]));
    const guardList = employees.filter((e) => e.active && e.department === GUARD_DEPARTMENT);

    const guards: GuardRow[] = [];
    for (const employee of guardList) {
      const open = (attendance ?? []).find(
        (a) => a.userId === employee.id && !a.clockedOut && nowMs - a.clockInMs < MAX_SHIFT_MS,
      );
      if (!open) continue;
      const times: CheckinTimes = {
        clockInMs: open.clockInMs,
        workDate: open.workDate,
        shift: findShift(shifts, employee.shiftId),
      };
      guards.push({
        attendance: open,
        employee,
        slots: openedSlots(times, nowMs).map((slotMs) => {
          const checkin = byId.get(checkinId(open.id, slotMs)) ?? null;
          return { slotMs, checkin, state: slotState(slotMs, checkin?.receivedMs ?? null, nowMs) };
        }),
      });
    }

    const notClockedIn = guardList.flatMap((employee) => {
      const shift = findShift(shifts, employee.shiftId);
      if (!shift) return [];
      const workDate = shiftWorkDate(nowMs, shift);
      const { startMs, endMs } = shiftBounds(workDate, shift);
      if (nowMs < startMs + graceMinutes * 60000 || nowMs >= endMs) return [];
      const present = (attendance ?? []).some(
        (a) => a.userId === employee.id && (a.workDate === workDate || !a.clockedOut),
      );
      const onLeave = requests.some(
        (q) =>
          q.userId === employee.id &&
          q.status === 'approved' &&
          q.type.startsWith('leave_') &&
          q.startDate <= workDate &&
          q.endDate >= workDate,
      );
      return present || onLeave ? [] : [{ employee, shift }];
    });

    return {
      guards,
      notClockedIn,
      helpCalls: (checkins ?? []).filter((c) => c.kind === 'help' && !c.handledByName),
      missed: guards.flatMap((guard) => {
        // The alert stays while the next hour is waiting, until the guard answers.
        const last = guard.slots.filter((s) => s.state !== 'due' && s.state !== 'overdue').at(-1);
        return last?.state === 'missed' ? [{ guard, slotMs: last.slotMs }] : [];
      }),
    };
  }, [attendance, checkins, employees, requests, shifts, graceMinutes, nowMs]);

  // One sound for each new call for help or newly missed check-in.
  const alerted = useRef(new Set<string>());
  useEffect(() => {
    const keys = [
      ...board.helpCalls.map((c) => c.id),
      ...board.missed.map((m) => checkinId(m.guard.attendance.id, m.slotMs)),
    ];
    const fresh = keys.filter((k) => !alerted.current.has(k));
    if (fresh.length === 0) return;
    fresh.forEach((k) => alerted.current.add(k));
    playAlertSound();
  }, [board]);

  return {
    ...board,
    // A phone number is loaded separately, so it can be empty at first.
    phoneOf: (userId) => employees.find((e) => e.id === userId)?.phone ?? '',
    loading: checkins === null || attendance === null,
    failed,
    handle: markHandled,
  };
}

function CallLink({ phone, locale }: { phone: string; locale: Locale }) {
  if (!phone) return null;
  return (
    <a
      href={`tel:${phone}`}
      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold whitespace-nowrap"
    >
      <Phone className="w-4 h-4" aria-hidden />
      {locale === 'mn' ? 'Залгах' : 'Call'} {phone}
    </a>
  );
}

function MapLink({ checkin, locale }: { checkin: Checkin; locale: Locale }) {
  if (checkin.lat === null || checkin.lng === null) return null;
  return (
    <a
      href={`https://www.openstreetmap.org/?mlat=${checkin.lat}&mlon=${checkin.lng}#map=18/${checkin.lat}/${checkin.lng}`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-sm underline"
    >
      <MapPin className="w-4 h-4" aria-hidden />
      {locale === 'mn' ? 'Байршил' : 'Location'}
    </a>
  );
}

/** Shown to managers and admins above every page. */
export function CheckinAlerts({
  locale,
  board,
  onHandle,
}: {
  locale: Locale;
  board: CheckinBoardData;
  onHandle: (id: string) => Promise<void>;
}) {
  const mn = locale === 'mn';
  const [error, setError] = useState(false);
  if (board.helpCalls.length === 0 && board.missed.length === 0 && !board.failed) return null;
  return (
    <div role="alert" className="space-y-3">
      {board.failed && (
        <div className="px-5 py-4 rounded-xl bg-rose-600 text-white font-semibold">
          {mn
            ? 'Цагийн мэдээг ачаалж чадсангүй. Хуудсыг дахин ачаална уу.'
            : 'Hourly check-ins could not be loaded. Reload the page.'}
        </div>
      )}
      {board.helpCalls.map((c) => (
        <div
          key={c.id}
          className="px-5 py-4 rounded-xl bg-rose-600 text-white flex flex-wrap items-center gap-x-4 gap-y-3"
        >
          <Siren className="w-6 h-6 shrink-0" aria-hidden />
          <span className="text-lg font-bold">
            {mn
              ? `${c.employeeName} тусламж дуудлаа (${hour(c.receivedMs)})`
              : `${c.employeeName} called for help (${hour(c.receivedMs)})`}
          </span>
          <CallLink phone={board.phoneOf(c.userId)} locale={locale} />
          <MapLink checkin={c} locale={locale} />
          <button
            onClick={() => {
              setError(false);
              onHandle(c.id).catch(() => setError(true));
            }}
            className="px-3 py-2 rounded-lg bg-white text-rose-700 text-sm font-semibold"
          >
            {mn ? 'Хүлээн авлаа' : 'I am handling this'}
          </button>
          {error && <span>{mn ? 'Хадгалж чадсангүй.' : 'Could not save.'}</span>}
        </div>
      ))}
      {board.missed.map(({ guard: g, slotMs }) => (
        <div
          key={g.attendance.id}
          className="px-5 py-3 rounded-xl border-2 border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100 flex flex-wrap items-center gap-x-4 gap-y-2"
        >
          <span className="font-semibold">
            {mn
              ? `${g.employee.fullName} ${hour(slotMs)} цагийн мэдээ өгөөгүй`
              : `${g.employee.fullName} missed the ${hour(slotMs)} check-in`}
            {g.attendance.locationName && ` · ${g.attendance.locationName}`}
          </span>
          <CallLink phone={board.phoneOf(g.employee.id)} locale={locale} />
        </div>
      ))}
    </div>
  );
}

const STATE_STYLE: Record<CheckinState, string> = {
  answered: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  answeredLate: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  due: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  overdue: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  missed: 'bg-rose-600 text-white',
};

const STATE_LABEL: Record<CheckinState, { mn: string; en: string }> = {
  answered: { mn: 'Хэвийн', en: 'All well' },
  answeredLate: { mn: 'Хоцорч өгсөн', en: 'Sent late' },
  due: { mn: 'Хүлээж байна', en: 'Waiting' },
  overdue: { mn: 'Хоцорч байна', en: 'Overdue' },
  missed: { mn: 'Өгөөгүй', en: 'Missed' },
};

function PlayButton({ id, locale }: { id: string; locale: Locale }) {
  const mn = locale === 'mn';
  const [url, setUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  if (url) return <audio src={url} controls autoPlay className="h-9 max-w-full" />;
  if (note) return <span className="text-xs">{note}</span>;
  return (
    <button
      onClick={() => {
        loadRecording(id).then(
          (blob) =>
            blob
              ? setUrl(URL.createObjectURL(blob))
              : setNote(mn ? 'Бичлэг устсан' : 'Recording deleted'),
          () => setNote(mn ? 'Ачаалж чадсангүй' : 'Could not load'),
        );
      }}
      aria-label={mn ? 'Бичлэг сонсох' : 'Play recording'}
      className="p-2 rounded-lg border border-slate-300 dark:border-slate-600"
    >
      <Play className="w-4 h-4" aria-hidden />
    </button>
  );
}

export function CheckinBoard({ locale, board }: { locale: Locale; board: CheckinBoardData }) {
  const mn = locale === 'mn';
  const card =
    'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6';
  if (board.loading) {
    return <div className={card}>{mn ? 'Ачаалж байна...' : 'Loading...'}</div>;
  }
  return (
    <div className="space-y-6">
      {board.notClockedIn.length > 0 && (
        <section className={card}>
          <h3 className="text-base font-semibold mb-3">
            {mn ? 'Ээлж эхэлсэн ч ирц бүртгүүлээгүй' : 'Shift started, not clocked in'}
          </h3>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {board.notClockedIn.map(({ employee, shift }) => (
              <li key={employee.id} className="py-3 flex flex-wrap items-center gap-4">
                <span className="font-medium">{employee.fullName}</span>
                <span className="text-sm text-slate-500">
                  {shift.startTime} – {shift.endTime}
                </span>
                <CallLink phone={employee.phone} locale={locale} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={card}>
        <h3 className="text-base font-semibold">
          {mn ? 'Ээлжид гарсан хамгаалагчид' : 'Guards on shift'} ({board.guards.length})
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          {mn
            ? `«${GUARD_DEPARTMENT}» хэлтсийн ажилтнууд цаг тутам мэдээ өгнө. 15 минут хоцорвол энд улаанаар харагдана.`
            : `People in the “${GUARD_DEPARTMENT}” department check in every hour. After 15 minutes without an answer, the hour turns red.`}
        </p>
        {board.guards.length === 0 && (
          <p className="py-6 text-slate-500">
            {mn ? 'Одоогоор ээлжид гарсан хамгаалагч алга.' : 'No guards are clocked in right now.'}
          </p>
        )}
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {board.guards.map((g) => (
            <li key={g.attendance.id} className="py-4 space-y-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="font-semibold">{g.employee.fullName}</span>
                <span className="text-sm text-slate-500">
                  {g.attendance.locationName}
                  {g.attendance.locationName && ' · '}
                  {mn ? 'Ирсэн' : 'Clocked in'} {hour(g.attendance.clockInMs)}
                </span>
                <CallLink phone={board.phoneOf(g.employee.id)} locale={locale} />
              </div>
              <ol className="flex flex-wrap gap-2">
                {g.slots.map(({ slotMs, state, checkin }) => (
                  <li
                    key={slotMs}
                    className={`rounded-xl px-3 py-2 text-sm flex flex-wrap items-center gap-2 ${STATE_STYLE[state]}`}
                  >
                    <span className="font-mono-num font-semibold">{hour(slotMs)}</span>
                    <span>{STATE_LABEL[state][locale]}</span>
                    {checkin?.hasAudio && <PlayButton id={checkin.id} locale={locale} />}
                    {checkin && !checkin.hasAudio && (
                      <span className="text-xs">{mn ? '(дуугүй)' : '(no voice)'}</span>
                    )}
                    {checkin && <MapLink checkin={checkin} locale={locale} />}
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
