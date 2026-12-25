import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { Check, Copy, Crosshair, Download, Nfc, Plus } from 'lucide-react';
import {
  Employee,
  Locale,
  WorkLocation,
  downloadCsv,
  formatUbTime,
} from '../data/timelyData';
import { toCheckpoint, toScan } from '../hooks/usePatrol';
import { db } from '../lib/firebase';
import {
  Checkpoint,
  CheckpointScan,
  DEFAULT_CHECKPOINT_RADIUS,
  TrackPoint,
  canUseWebNfc,
  newTagCode,
  readGps,
  scanPlace,
  tagUrl,
  ubDateStr,
  writeTag,
} from '../lib/patrol';
import { GeofenceMap } from './GeofenceMap';

const SCAN_LIMIT = 1000;
const TRACK_LIMIT = 1600;
const LATE_SEND_MS = 5 * 60 * 1000;

const card =
  'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl';
const field =
  'w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-base';
const smallButton =
  'inline-flex items-center gap-1.5 px-3 h-10 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800';

interface PatrolAdminProps {
  locale: Locale;
  currentUserId: string;
  employees: Employee[];
  locations: WorkLocation[];
  onAudit: (entity: string, action: string, detail: string) => Promise<void>;
}

export function PatrolAdmin({
  locale,
  currentUserId,
  employees,
  locations,
  onAudit,
}: PatrolAdminProps) {
  const mn = locale === 'mn';
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [tagCodes, setTagCodes] = useState<Record<string, string>>({});
  const [scans, setScans] = useState<CheckpointScan[]>([]);
  const [track, setTrack] = useState<TrackPoint[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [date, setDate] = useState(() => ubDateStr(Date.now()));
  const [guardId, setGuardId] = useState('');

  const [name, setName] = useState('');
  const [siteId, setSiteId] = useState('');
  const [radius, setRadius] = useState(DEFAULT_CHECKPOINT_RADIUS);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [writingId, setWritingId] = useState<string | null>(null);
  const writeAbort = useRef<AbortController | null>(null);

  const onLoadError = (err: unknown) => {
    console.error('Patrol data:', err);
    setLoadFailed(true);
  };

  useEffect(() => () => writeAbort.current?.abort(), []);

  useEffect(() => {
    const unsubs = [
      onSnapshot(
        query(collection(db, 'checkpoints'), limit(500)),
        (snap) => setCheckpoints(snap.docs.map(toCheckpoint)),
        onLoadError,
      ),
      onSnapshot(
        query(collection(db, 'checkpointTags'), limit(500)),
        (snap) =>
          setTagCodes(
            Object.fromEntries(snap.docs.map((d) => [String(d.data().checkpointId), d.id])),
          ),
        onLoadError,
      ),
    ];
    return () => unsubs.forEach((fn) => fn());
  }, []);

  useEffect(() => {
    setScans([]);
    if (!date) return;
    return onSnapshot(
      query(collection(db, 'checkpointScans'), where('workDate', '==', date), limit(SCAN_LIMIT)),
      (snap) => setScans(snap.docs.map(toScan)),
      onLoadError,
    );
  }, [date]);

  useEffect(() => {
    setTrack([]);
    if (!date || !guardId) return;
    return onSnapshot(
      query(
        collection(db, 'trackPoints'),
        where('userId', '==', guardId),
        where('workDate', '==', date),
        limit(TRACK_LIMIT),
      ),
      (snap) =>
        setTrack(
          snap.docs
            .map((d) => d.data() as TrackPoint)
            .sort((a, b) => a.recordedAtIso.localeCompare(b.recordedAtIso)),
        ),
      onLoadError,
    );
  }, [date, guardId]);

  const active = useMemo(
    () => checkpoints.filter((c) => c.active).sort((a, b) => a.name.localeCompare(b.name)),
    [checkpoints],
  );
  const shown = useMemo(
    () =>
      scans
        .filter((s) => !guardId || s.userId === guardId)
        .sort((a, b) => b.scannedAtIso.localeCompare(a.scannedAtIso))
        .map((s) => ({
          ...s,
          ...scanPlace(s.gps, checkpoints.find((c) => c.id === s.checkpointId)),
          sentLate:
            s.receivedAtIso !== null &&
            Date.parse(s.receivedAtIso) - Date.parse(s.scannedAtIso) > LATE_SEND_MS,
        })),
    [scans, guardId, checkpoints],
  );
  const siteName = (id: string) => locations.find((l) => l.id === id)?.name ?? '—';
  const site = locations.find((l) => l.id === siteId) ?? locations[0];
  const guard = employees.find((e) => e.id === guardId);
  const guardSites = guard?.workLocationIds ?? [];
  const expected = active.filter(
    (c) => guardSites.length === 0 || guardSites.includes(c.locationId),
  );
  const missed = expected.filter((c) => !shown.some((s) => s.checkpointId === c.id));

  const checkpointPins = useMemo(
    () =>
      active.map((c) => ({
        lat: c.lat,
        lng: c.lng,
        label: c.name,
        done: shown.some((s) => s.checkpointId === c.id),
      })),
    [active, shown],
  );
  const scanPins = useMemo(
    () =>
      shown
        .filter((s) => s.gps)
        .map((s) => ({
          lat: s.gps!.lat,
          lng: s.gps!.lng,
          label: `${s.employeeName} · ${s.checkpointName} · ${formatUbTime(s.scannedAtIso)}`,
          inside: s.place === 'near',
        })),
    [shown],
  );

  const placeLabel = (s: (typeof shown)[number]) =>
    s.place === 'near'
      ? mn ? 'Цэг дээр' : 'At the checkpoint'
      : s.place === 'far'
      ? `${mn ? 'Хол байсан' : 'Far away'}: ${Math.round(s.meters ?? 0)} ${mn ? 'м' : 'm'}`
      : mn ? 'GPS байхгүй' : 'No GPS';

  // The change is already saved at this point, so a failed log entry must not report it as failed.
  const audit = (action: string, detail: string) => {
    onAudit('checkpoints', action, detail).catch((err) => console.error('Audit log:', err));
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!site || !pin || !name.trim()) return;
    setBusy(true);
    setMessage(null);
    const id = `chk-${Date.now()}`;
    const stamp = { createdBy: currentUserId, createdAt: serverTimestamp() };
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'checkpoints', id), {
        name: name.trim().slice(0, 120),
        locationId: site.id,
        ...pin,
        radiusMeters: radius,
        active: true,
        ...stamp,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'checkpointTags', newTagCode()), { checkpointId: id, ...stamp });
      await batch.commit();
      setMessage({
        text: mn ? `"${name.trim()}" нэмэгдлээ. Одоо шошгыг нь бичнэ үү.` : `"${name.trim()}" added. Now write its tag.`,
        error: false,
      });
      setName('');
      setPin(null);
      audit('create', `${name.trim()} (${site.name})`);
    } catch (err) {
      console.error('Checkpoint:', err);
      setMessage({
        text: mn ? 'Шалгах цэгийг хадгалж чадсангүй.' : 'The checkpoint could not be saved.',
        error: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (c: Checkpoint) => {
    const ok = window.confirm(
      mn
        ? `"${c.name}" цэгийг хаах уу? Шошго нь ажиллахаа болино. Өмнөх бүртгэл хэвээр үлдэнэ.`
        : `Switch off "${c.name}"? Its tag will stop working. Past scans are kept.`,
    );
    if (!ok) return;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'checkpoints', c.id), { active: false, updatedAt: serverTimestamp() });
      if (tagCodes[c.id]) batch.delete(doc(db, 'checkpointTags', tagCodes[c.id]));
      await batch.commit();
      audit('deactivate', c.name);
    } catch (err) {
      console.error('Checkpoint:', err);
      setMessage({ text: mn ? 'Цэгийг хааж чадсангүй.' : 'The checkpoint could not be switched off.', error: true });
    }
  };

  const handleUseGps = async () => {
    const fix = await readGps();
    if (fix) {
      setPin({ lat: fix.lat, lng: fix.lng });
      setMessage({
        text: mn ? `Байршил авлаа (±${fix.accuracyMeters} м).` : `Position set (±${fix.accuracyMeters} m).`,
        error: false,
      });
    } else {
      setMessage({ text: mn ? 'GPS байршил авч чадсангүй.' : 'Could not get a GPS position.', error: true });
    }
  };

  const handleWrite = async (c: Checkpoint) => {
    writeAbort.current?.abort();
    const abort = new AbortController();
    writeAbort.current = abort;
    setWritingId(c.id);
    setMessage({
      text: mn ? `Утсаа "${c.name}" цэгийн шошгонд ойртуулна уу.` : `Hold the phone to the tag for "${c.name}".`,
      error: false,
    });
    try {
      await writeTag(tagCodes[c.id], abort.signal);
      setMessage({ text: mn ? `"${c.name}" шошго бичигдлээ.` : `Tag written for "${c.name}".`, error: false });
      setWritingId(null);
    } catch (err) {
      if (abort.signal.aborted) return;
      console.error('NFC write:', err);
      setMessage({ text: mn ? 'Шошго бичиж чадсангүй. NFC асаалттай эсэхийг шалгана уу.' : 'The tag could not be written. Check that NFC is on.', error: true });
      setWritingId(null);
    }
  };

  const handleCopy = async (c: Checkpoint) => {
    try {
      await navigator.clipboard.writeText(tagUrl(tagCodes[c.id]));
      setCopiedId(c.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setMessage({ text: tagUrl(tagCodes[c.id]), error: false });
    }
  };

  const handleExport = () => {
    downloadCsv(`bgc_time_patrol_${date}.csv`, [
      ['Shift date', 'Scanned', 'Received', 'Guard', 'Site', 'Checkpoint', 'Position', 'Metres away', 'GPS accuracy (m)', 'Read by', 'On shift'],
      ...shown.map((s) => [
        s.workDate,
        s.scannedAtIso,
        s.receivedAtIso ?? '',
        s.employeeName,
        siteName(s.locationId),
        s.checkpointName,
        s.place,
        s.meters === null ? '' : Math.round(s.meters),
        s.gps?.accuracyMeters ?? '',
        s.method,
        s.attendanceId ? 'Yes' : 'No',
      ]),
    ]);
  };

  return (
    <div className="space-y-6 text-base">
      {loadFailed && (
        <div className="rounded-xl px-5 py-4 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100">
          {mn
            ? 'Эргүүлийн мэдээллийг ачаалж чадсангүй. Firestore-ийн шинэ дүрэм нийтлэгдсэн эсэхийг шалгана уу.'
            : 'Patrol data could not be loaded. Check that the new Firestore rules are published.'}
        </div>
      )}

      <section className={`${card} p-5 sm:p-6 space-y-4`}>
        <div className="flex flex-wrap items-end gap-3">
          <h2 className="text-lg font-semibold mr-auto self-center">
            {mn ? 'Эргүүлийн бүртгэл' : 'Patrols'}
          </h2>
          <label className="text-sm">
            <span className="block mb-1">{mn ? 'Ээлжийн огноо' : 'Shift date'}</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
          </label>
          <label className="text-sm">
            <span className="block mb-1">{mn ? 'Хамгаалагч' : 'Guard'}</span>
            <select value={guardId} onChange={(e) => setGuardId(e.target.value)} className={field}>
              <option value="">{mn ? 'Бүгд' : 'Everyone'}</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.fullName}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={handleExport} className={`${smallButton} h-11`}>
            <Download className="w-4 h-4" /> CSV
          </button>
        </div>

        <GeofenceMap
          locations={locations}
          checkpointPins={checkpointPins}
          attendancePins={scanPins}
          track={track}
          center={[site?.lat ?? 47.9185, site?.lng ?? 106.9176]}
          zoom={16}
          heightClass="h-96"
        />
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {guardId
            ? mn
              ? `Нил ягаан зураас: явсан зам (${track.length} цэг). Утас түгжигдсэн эсвэл апп хаалттай үед зам бүртгэгдэхгүй тул завсар гарч болно.`
              : `Purple line: route walked (${track.length} points). Nothing is recorded while the phone is locked or the app is closed, so expect gaps.`
            : mn ? 'Явсан замыг харахын тулд хамгаалагч сонгоно уу.' : 'Choose a guard to see the route they walked.'}
          {track.length === TRACK_LIMIT && (mn ? ' Замын зөвхөн нэг хэсгийг харуулж байна.' : ' Only part of the route is shown.')}
        </p>

        <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 px-4 py-3">
          <strong>
            {mn ? 'Уншаагүй цэг' : 'Not scanned'}: {missed.length} / {expected.length}
          </strong>
          {missed.length > 0 && <span> · {missed.map((c) => c.name).join(', ')}</span>}
        </div>

        {shown.length === 0 ? (
          <p className="py-4 text-slate-600 dark:text-slate-300">
            {mn ? 'Энэ өдөр уншсан шалгах цэг алга.' : 'No checkpoints were scanned on this date.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-sm text-slate-600 dark:text-slate-300">
                <tr>
                  {(mn
                    ? ['Цаг', 'Хамгаалагч', 'Шалгах цэг', 'Утасны байршил', 'Тэмдэглэл']
                    : ['Time', 'Guard', 'Checkpoint', 'Phone position', 'Notes']
                  ).map((h) => (
                    <th key={h} className="py-2 pr-4 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {shown.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 pr-4 font-mono-num">{formatUbTime(s.scannedAtIso)}</td>
                    <td className="py-3 pr-4">{s.employeeName}</td>
                    <td className="py-3 pr-4">
                      {s.checkpointName}
                      <div className="text-sm text-slate-600 dark:text-slate-300">{siteName(s.locationId)}</div>
                    </td>
                    <td
                      className={`py-3 pr-4 font-medium ${
                        s.place === 'near'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {placeLabel(s)}
                    </td>
                    <td className="py-3 text-sm">
                      {[
                        !s.attendanceId && (mn ? 'Ажил эхлээгүй үед' : 'Not clocked in'),
                        s.sentLate &&
                          `${mn ? 'Хожуу илгээсэн' : 'Sent late'}: ${formatUbTime(s.receivedAtIso!)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {scans.length === SCAN_LIMIT && (
              <p className="pt-3 text-sm">
                {mn ? `Зөвхөн ${SCAN_LIMIT} бүртгэл харуулж байна.` : `Only ${SCAN_LIMIT} scans are shown.`}
              </p>
            )}
          </div>
        )}
      </section>

      <section className={`${card} p-5 sm:p-6 space-y-4`}>
        <h2 className="text-lg font-semibold">{mn ? 'Шалгах цэг нэмэх' : 'Add a checkpoint'}</h2>
        {message && (
          <div
            role="status"
            className={`rounded-xl px-4 py-3 break-all ${
              message.error
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100'
            }`}
          >
            {message.text}
          </div>
        )}
        {!site ? (
          <p>{mn ? 'Эхлээд ажлын байршил нэмнэ үү.' : 'Add a work location first.'}</p>
        ) : (
          <form onSubmit={(e) => void handleAdd(e)} className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <label className="block text-sm">
                <span className="block mb-1">{mn ? 'Нэр' : 'Name'}</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  maxLength={120}
                  placeholder={mn ? 'Жишээ: Хойд хаалга' : 'For example: North gate'}
                  className={field}
                />
              </label>
              <label className="block text-sm">
                <span className="block mb-1">{mn ? 'Ажлын байршил' : 'Site'}</span>
                <select value={site.id} onChange={(e) => setSiteId(e.target.value)} className={field}>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="block mb-1">{mn ? 'Зөвшөөрөх зай (м)' : 'Allowed distance (m)'}</span>
                <input
                  type="number"
                  min={10}
                  max={500}
                  value={radius}
                  onChange={(e) => setRadius(Number(e.target.value))}
                  className={field}
                />
              </label>
              <button type="button" onClick={() => void handleUseGps()} className={smallButton}>
                <Crosshair className="w-4 h-4" /> {mn ? 'Миний байршил' : 'Use my position'}
              </button>
              <button
                type="submit"
                disabled={busy || !pin}
                className="w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold inline-flex items-center justify-center gap-2"
              >
                <Plus className="w-5 h-5" />
                {pin
                  ? mn ? 'Цэг нэмэх' : 'Add checkpoint'
                  : mn ? 'Газрын зураг дээр цэгээ тавина уу' : 'Place it on the map first'}
              </button>
            </div>
            <GeofenceMap
              key={site.id}
              locations={locations}
              checkpointPins={checkpointPins}
              draftPin={pin && { ...pin, radiusMeters: radius }}
              center={[site.lat, site.lng]}
              zoom={17}
              heightClass="h-80"
              onMapClick={(lat, lng) => setPin({ lat, lng })}
            />
          </form>
        )}
      </section>

      <section className={`${card} p-5 sm:p-6 space-y-3`}>
        <h2 className="text-lg font-semibold">
          {mn ? 'Шошго' : 'Tags'} ({active.length})
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {mn
            ? 'Шошго бүрт өөрийн холбоосыг бичнэ. Android Chrome дээр шууд бичиж болно. Бусад утсанд холбоосыг хуулж, NFC бичдэг аппаар бичнэ. Холбоосыг хамгаалагчид бүү өгөөрэй.'
            : 'Each tag holds its own link. Chrome on Android can write it here. On other phones, copy the link into an NFC writing app. Do not give the links to guards.'}
        </p>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {active.map((c) => (
            <li key={c.id} className="py-3 flex flex-wrap items-center gap-2">
              <div className="mr-auto">
                <div className="font-medium">{c.name}</div>
                <div className="text-sm text-slate-600 dark:text-slate-300">
                  {siteName(c.locationId)} · {c.radiusMeters} {mn ? 'м' : 'm'}
                </div>
              </div>
              {tagCodes[c.id] && canUseWebNfc() && (
                <button type="button" onClick={() => void handleWrite(c)} className={smallButton}>
                  <Nfc className="w-4 h-4" />
                  {writingId === c.id ? (mn ? 'Хүлээж байна' : 'Waiting for tag') : mn ? 'Шошго бичих' : 'Write tag'}
                </button>
              )}
              {tagCodes[c.id] && (
                <button type="button" onClick={() => void handleCopy(c)} className={smallButton}>
                  {copiedId === c.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedId === c.id ? (mn ? 'Хуулсан' : 'Copied') : mn ? 'Холбоос хуулах' : 'Copy link'}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleRemove(c)}
                className={`${smallButton} text-rose-700 dark:text-rose-400`}
              >
                {mn ? 'Хаах' : 'Switch off'}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
