import { useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  Clock,
  Crosshair,
  Fingerprint,
  LogOut,
  MapPin,
  RefreshCw,
  Wifi,
  WifiOff,
  AlertTriangle,
} from 'lucide-react';
import {
  AttendanceRecord,
  COPY,
  Employee,
  Locale,
  MONGOLIA_HOLIDAYS,
  OrgSettings,
  ShiftTemplate,
  WorkLocation,
  evaluateGeofence,
  formatUbClock,
  formatUbTime,
} from '../data/timelyData';
import { GeofenceMap } from './GeofenceMap';

interface ClockViewProps {
  locale: Locale;
  employee: Employee;
  shift: ShiftTemplate;
  locations: WorkLocation[];
  settings: OrgSettings;
  records: AttendanceRecord[];
  isOffline: boolean;
  onToggleOffline: () => void;
  onSyncNow: () => void;
  onClockIn: (params: {
    lat: number;
    lng: number;
    insideGeofence: boolean;
    isRemote: boolean;
    isMockLocation: boolean;
    distanceMeters: number;
    locationId?: string;
    locationName?: string;
  }) => Promise<{ ok: boolean; message: string }> | { ok: boolean; message: string };
  onClockOut: (
    recordId: string,
  ) => Promise<{ ok: boolean; message: string }> | { ok: boolean; message: string };
}

export function ClockView({
  locale,
  employee,
  shift,
  locations,
  settings,
  records,
  isOffline,
  onToggleOffline,
  onSyncNow,
  onClockIn,
  onClockOut,
}: ClockViewProps) {
  const t = COPY[locale];
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [scenario, setScenario] = useState<'custom' | 'office' | 'outside' | 'mock'>('office');
  const [pin, setPin] = useState<{ lat: number; lng: number }>({
    lat: locations[0]?.lat ?? 47.9185,
    lng: locations[0]?.lng ?? 106.9176,
  });
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const effectiveLocations = useMemo(() => {
    const ids = employee.workLocationIds;
    if (!ids || ids.length === 0) return locations;
    const assigned = locations.filter((l) => ids.includes(l.id));
    return assigned.length > 0 ? assigned : locations;
  }, [employee.workLocationIds, locations]);

  // Keep pin synced when first location loads from Firestore
  useEffect(() => {
    if (scenario === 'office' && effectiveLocations[0]) {
      setPin({ lat: effectiveLocations[0].lat, lng: effectiveLocations[0].lng });
    }
  }, [effectiveLocations, scenario]);

  const myRecords = records.filter((r) => r.userId === employee.id);
  const openRecord = myRecords.find((r) => r.clockOutUtc === null) ?? null;
  const pendingCount = records.filter((r) => r.pendingSync).length;

  const geo = evaluateGeofence(pin.lat, pin.lng, effectiveLocations);
  const activeRadius = geo.location?.radiusMeters ?? 100;

  const handleUseRealGps = () => {
    if (!navigator.geolocation) {
      setFeedback({
        text: locale === 'mn' ? 'Төхөөрөмж GPS дэмжихгүй байна.' : 'Geolocation is not supported on this device.',
        error: true,
      });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setScenario('custom');
        setPin({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setFeedback({
          text: locale === 'mn' ? 'Бодит GPS байршил авлаа.' : 'Updated to your current GPS position.',
          error: false,
        });
      },
      (err) => {
        setFeedback({ text: err.message, error: true });
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleAction = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (openRecord) {
        const res = await onClockOut(openRecord.id);
        setFeedback({ text: res.message, error: !res.ok });
      } else {
        const isMock = scenario === 'mock';
        const isRemote = !geo.inside && employee.remoteAllowed;
        const res = await onClockIn({
          lat: pin.lat,
          lng: pin.lng,
          insideGeofence: geo.inside,
          isRemote,
          isMockLocation: isMock,
          distanceMeters: Number.isFinite(geo.distanceMeters) ? geo.distanceMeters : 0,
          locationId: geo.location?.id,
          locationName: geo.location?.name,
        });
        setFeedback({ text: res.message, error: !res.ok || isMock });
      }
    } finally {
      setBusy(false);
    }
  };

  const days =
    locale === 'mn'
      ? ['Дав', 'Мяг', 'Лха', 'Пүр', 'Баа', 'Бям', 'Ням']
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Clock Anchor */}
      <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col items-center text-center">
        <div className="w-full flex flex-wrap items-center justify-between gap-3 mb-6">
          <div className="text-left">
            <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
              {employee.fullName} · {employee.position}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {settings.timezone} (UTC+8)
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onToggleOffline}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                isOffline
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              {isOffline ? t.offlineMode : t.onlineMode}
            </button>
            {pendingCount > 0 && !isOffline && (
              <button
                onClick={onSyncNow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t.syncNow} ({pendingCount})
              </button>
            )}
          </div>
        </div>

        <div className="font-mono-num text-5xl sm:text-6xl font-bold tracking-tight text-slate-900 dark:text-white">
          {formatUbClock(nowMs)}
        </div>

        <div className="mt-3 text-sm font-medium text-slate-600 dark:text-slate-300">
          {openRecord ? (
            <span className="text-emerald-700 dark:text-emerald-400">
              {formatUbTime(openRecord.clockInUtc)} {t.workingSince}
              {openRecord.pendingSync ? ` · ${t.pendingSync}` : ''}
            </span>
          ) : (
            t.notIn
          )}
        </div>

        {/* Large Circular Clock Button */}
        <button
          onClick={() => void handleAction()}
          disabled={busy}
          className={`mt-8 mb-6 w-52 h-52 sm:w-56 sm:h-56 rounded-full flex flex-col items-center justify-center gap-3 text-white font-semibold shadow-lg transition-transform active:scale-[0.97] disabled:opacity-70 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/40 ${
            openRecord
              ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/20'
              : 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/25'
          }`}
        >
          {openRecord ? (
            <LogOut className="w-10 h-10" strokeWidth={1.75} />
          ) : (
            <Fingerprint className="w-11 h-11" strokeWidth={1.75} />
          )}
          <span className="text-xl tracking-tight">
            {busy
              ? locale === 'mn'
                ? 'Хадгалж байна...'
                : 'Saving...'
              : openRecord
              ? t.clockOut
              : t.clockIn}
          </span>
        </button>

        <div
          className={`text-xs font-semibold mb-3 ${
            geo.inside
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-rose-700 dark:text-rose-400'
          }`}
        >
          {locations.length === 0
            ? locale === 'mn'
              ? 'Админ ажлын байршил нэмээгүй байна.'
              : 'No job locations configured yet.'
            : geo.inside
            ? `${locale === 'mn' ? 'Зөвшөөрөгдсөн бүсэд байна' : 'Inside geofence'} (${Math.round(geo.distanceMeters)}м / ${activeRadius}м)`
            : `${locale === 'mn' ? 'Бүсээс гадуур' : 'Outside geofence'} (${Math.round(geo.distanceMeters)}м / ${activeRadius}м)`}
        </div>

        {pendingCount > 0 && (
          <div className="text-xs font-medium text-amber-700 dark:text-amber-400 mb-3">
            {t.pendingSync}: {pendingCount}
          </div>
        )}

        {feedback && (
          <div
            className={`w-full max-w-md px-4 py-3 rounded-xl text-sm flex items-start gap-2.5 text-left ${
              feedback.error
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
            }`}
          >
            {feedback.error ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Shift metadata */}
        <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 w-full flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Clock className="w-3.5 h-3.5" />
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {t.todayShift}: {shift.startTime} – {shift.endTime}
            </span>
          </div>
          <div>
            {shift.breakMinutes}м {t.breakMin} · {settings.graceMinutes}м {t.graceMin}
          </div>
        </div>
      </div>

      {/* Interactive Location Simulation Map + Weekly Schedule */}
      <div className="lg:col-span-6 flex flex-col gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {t.gpsScenario}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {locale === 'mn'
                  ? 'Газрын зураг дээр дарж байршлаа шилжүүлнэ (цэнхэр тойрог = 100м бүс)'
                  : 'Click anywhere on the map to move your pin (blue circle = job radius)'}
              </p>
            </div>
            <button
              onClick={handleUseRealGps}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Crosshair className="w-3.5 h-3.5" />
              {locale === 'mn' ? 'Миний GPS' : 'My GPS'}
            </button>
          </div>

          <GeofenceMap
            locations={effectiveLocations}
            userPosition={pin}
            userInside={geo.inside}
            center={[effectiveLocations[0]?.lat ?? 47.9185, effectiveLocations[0]?.lng ?? 106.9176]}
            zoom={16}
            heightClass="h-72"
            onMapClick={(lat, lng) => {
              setScenario('custom');
              setPin({ lat, lng });
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono-num">
              Pin: {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}
            </span>
            <span>
              {geo.location?.name ?? '—'} ·{' '}
              <span className="font-mono-num">
                {Number.isFinite(geo.distanceMeters) ? `${Math.round(geo.distanceMeters)}m` : '—'}
              </span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              {
                id: 'office' as const,
                label: locale === 'mn' ? 'Ажлын бүсэд' : 'Inside site',
                onClick: () => {
                  setScenario('office');
                  if (effectiveLocations[0]) {
                    setPin({ lat: effectiveLocations[0].lat, lng: effectiveLocations[0].lng });
                  }
                },
              },
              {
                id: 'outside' as const,
                label: locale === 'mn' ? 'Гадуур (250м)' : 'Outside (250m)',
                onClick: () => {
                  setScenario('outside');
                  const base = effectiveLocations[0] ?? { lat: 47.9185, lng: 106.9176 };
                  setPin({
                    lat: Number((base.lat + 0.0022).toFixed(6)),
                    lng: Number((base.lng + 0.0012).toFixed(6)),
                  });
                },
              },
              {
                id: 'mock' as const,
                label: t.gpsMock,
                onClick: () => {
                  setScenario('mock');
                  if (effectiveLocations[0]) {
                    setPin({ lat: effectiveLocations[0].lat, lng: effectiveLocations[0].lng });
                  }
                },
              },
            ].map((opt) => (
              <button
                key={opt.id}
                onClick={opt.onClick}
                className={`px-3 py-2 rounded-xl text-xs border transition-colors inline-flex items-center justify-center gap-1.5 ${
                  scenario === opt.id
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-slate-500" />
              {t.weeklySchedule}
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {shift.name}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {days.map((d, i) => {
              const isOff = i >= 5;
              return (
                <div
                  key={d}
                  className="py-2.5 flex items-center justify-between text-sm"
                >
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {d}
                  </span>
                  <span
                    className={`font-mono-num text-xs ${
                      isOff
                        ? 'text-slate-400 dark:text-slate-500'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {isOff
                      ? locale === 'mn'
                        ? 'Амралтын өдөр'
                        : 'Day off'
                      : `${shift.startTime} – ${shift.endTime}`}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface HistoryViewProps {
  locale: Locale;
  employee: Employee;
  records: AttendanceRecord[];
}

export function HistoryView({ locale, employee, records }: HistoryViewProps) {
  const t = COPY[locale];
  const [selectedDay, setSelectedDay] = useState<string>('2026-12-18');
  const myRecords = records
    .filter((r) => r.userId === employee.id)
    .sort((a, b) => b.workDate.localeCompare(a.workDate));

  const workedHours = myRecords.reduce((s, r) => s + r.workedMinutes, 0) / 60;
  const lateMins = myRecords.reduce((s, r) => s + r.lateMinutes, 0);
  const otHours = myRecords.reduce((s, r) => s + r.overtimeMinutes, 0) / 60;

  // December 2026 calendar grid (starts Tuesday)
  const calendarDays = Array.from({ length: 31 }, (_, i) => {
    const day = i + 1;
    const dateStr = `2026-12-${String(day).padStart(2, '0')}`;
    const rec = myRecords.find((r) => r.workDate === dateStr);
    const hol = MONGOLIA_HOLIDAYS.find((h) => h.date === dateStr);
    let status: 'none' | 'onTime' | 'late' | 'early' | 'holiday' = 'none';
    if (hol) status = 'holiday';
    else if (rec) {
      if (rec.lateMinutes > 0) status = 'late';
      else if (rec.earlyLeaveMinutes > 0) status = 'early';
      else status = 'onTime';
    }
    return { day, dateStr, rec, hol, status };
  });

  const selectedEntry = calendarDays.find((c) => c.dateStr === selectedDay);

  return (
    <div className="space-y-6">
      {/* Monthly Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: t.hoursWorked, value: `${workedHours.toFixed(1)}h` },
          { label: t.scheduledHours, value: '168.0h' },
          { label: t.lateMinutes, value: `${lateMins}m` },
          { label: t.overtimeHours, value: `${otHours.toFixed(1)}h` },
          { label: t.absentDays, value: '0' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</div>
            <div className="font-mono-num text-2xl font-bold text-slate-900 dark:text-white mt-1">
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Calendar */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              2026-12 · {t.monthlySummary}
            </h3>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {t.onTime} · {t.late} · {t.earlyLeave} · {t.holiday}
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
            {(locale === 'mn'
              ? ['Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя', 'Ня']
              : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
            ).map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {/* Dec 1, 2026 is Tuesday (1 empty leading cell) */}
            <div />
            {calendarDays.map((c) => {
              const isSelected = selectedDay === c.dateStr;
              let colorCls =
                'bg-slate-50 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 border-transparent';
              if (c.status === 'onTime')
                colorCls =
                  'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
              if (c.status === 'late')
                colorCls =
                  'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800';
              if (c.status === 'early')
                colorCls =
                  'bg-orange-50 dark:bg-orange-950/50 text-orange-800 dark:text-orange-300 border-orange-200 dark:border-orange-800';
              if (c.status === 'holiday')
                colorCls =
                  'bg-violet-50 dark:bg-violet-950/50 text-violet-800 dark:text-violet-300 border-violet-200 dark:border-violet-800';

              return (
                <button
                  key={c.dateStr}
                  onClick={() => setSelectedDay(c.dateStr)}
                  className={`aspect-square rounded-lg border text-xs font-mono-num font-medium flex flex-col items-center justify-center transition-all ${colorCls} ${
                    isSelected ? 'ring-2 ring-blue-600 ring-offset-1 dark:ring-offset-slate-900' : ''
                  }`}
                >
                  <span>{c.day}</span>
                  {c.status !== 'none' && (
                    <span className="text-[13px] font-sans leading-none mt-0.5">
                      {c.status === 'onTime'
                        ? locale === 'mn' ? 'Хэв' : 'OK'
                        : c.status === 'late'
                        ? locale === 'mn' ? 'Хоц' : 'Lt'
                        : c.status === 'early'
                        ? locale === 'mn' ? 'Эрт' : 'Er'
                        : locale === 'mn' ? 'Бая' : 'Hol'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day Details + Recent List */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white font-mono-num mb-3">
              {selectedDay}
            </h4>
            {selectedEntry?.hol ? (
              <div className="text-sm text-violet-700 dark:text-violet-300">
                {t.holiday}: {locale === 'mn' ? selectedEntry.hol.mn : selectedEntry.hol.en}
              </div>
            ) : selectedEntry?.rec ? (
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">
                    {locale === 'mn' ? 'Оролт / Гаралт' : 'In / Out'}
                  </dt>
                  <dd className="font-mono-num font-medium">
                    {formatUbTime(selectedEntry.rec.clockInUtc)} –{' '}
                    {selectedEntry.rec.clockOutUtc
                      ? formatUbTime(selectedEntry.rec.clockOutUtc)
                      : '...'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">{t.hoursWorked}</dt>
                  <dd className="font-mono-num font-medium">
                    {(selectedEntry.rec.workedMinutes / 60).toFixed(2)}h
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">{t.lateMinutes}</dt>
                  <dd className="font-mono-num font-medium">
                    {selectedEntry.rec.lateMinutes}m
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">GPS</dt>
                  <dd className="font-mono-num text-xs">
                    {selectedEntry.rec.inLat.toFixed(4)}, {selectedEntry.rec.inLng.toFixed(4)}
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="text-sm text-slate-500 dark:text-slate-400">
                {locale === 'mn'
                  ? 'Энэ өдрийн ирцийн бүртгэл байхгүй байна.'
                  : 'No attendance record logged for this day.'}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {myRecords.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setSelectedDay(r.workDate)}
                  className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white font-mono-num">
                      {r.workDate} ·{' '}
                      <span className="whitespace-nowrap">
                        {formatUbTime(r.clockInUtc)} –{' '}
                        {r.clockOutUtc ? formatUbTime(r.clockOutUtc) : '...'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {r.lateMinutes > 0
                        ? `${t.late} (+${r.lateMinutes}м)`
                        : r.earlyLeaveMinutes > 0
                        ? `${t.earlyLeave} (-${r.earlyLeaveMinutes}м)`
                        : t.onTime}
                      {r.isRemote ? ` · ${t.remote}` : ''}
                      {r.pendingSync ? ` · ${t.pendingSync}` : ''}
                      {r.isMockLocation ? ' · MOCK GPS' : ''}
                    </div>
                  </div>
                  <div className="font-mono-num text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {(r.workedMinutes / 60).toFixed(1)}h
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
