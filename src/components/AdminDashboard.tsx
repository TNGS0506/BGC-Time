import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatPhoneDisplay,
  generateTempPassword,
  isValidPhoneInput,
} from '../lib/firebase';
import {
  Announcement,
  AttendanceRecord,
  AuditEntry,
  COPY,
  Employee,
  Locale,
  OrgSettings,
  REQUEST_STATUS_LABELS,
  REQUEST_TYPE_LABELS,
  ShiftTemplate,
  WorkLocation,
  WorkRequest,
  computePayroll,
  downloadCsv,
  formatMnt,
  formatUbTime,
} from '../data/timelyData';
import { GeofenceMap } from './GeofenceMap';

type AdminSubTab =
  | 'dashboard'
  | 'attendance'
  | 'employees'
  | 'requests'
  | 'reports'
  | 'locations'
  | 'settings';

interface AdminDashboardProps {
  locale: Locale;
  employees: Employee[];
  records: AttendanceRecord[];
  requests: WorkRequest[];
  locations: WorkLocation[];
  shifts: ShiftTemplate[];
  announcements: Announcement[];
  auditLogs: AuditEntry[];
  settings: OrgSettings;
  onAddEmployee: (
    emp: Omit<Employee, 'id'> & { initialPassword: string },
  ) => Promise<{ ok: boolean; message?: string; phone?: string }>;
  onToggleRemote: (empId: string) => void;
  onDecideRequest: (id: string, status: 'approved' | 'rejected', comment: string) => void;
  onBulkApprove: () => void;
  onPostAnnouncement: (title: string, body: string) => void;
  onUpdateSettings: (next: OrgSettings) => void;
  onManualAddRecord: (userId: string, workDate: string, note: string) => void;
  onAddLocation: (loc: { name: string; address: string; lat: number; lng: number; radiusMeters: number }) => Promise<void> | void;
  onDeleteLocation: (id: string) => Promise<void> | void;
  onSeedDefaultLocations?: () => Promise<void> | void;
}

export function AdminDashboard({
  locale,
  employees,
  records,
  requests,
  locations,
  shifts,
  announcements,
  auditLogs,
  settings,
  onAddEmployee,
  onToggleRemote,
  onDecideRequest,
  onBulkApprove,
  onPostAnnouncement,
  onUpdateSettings,
  onManualAddRecord,
  onAddLocation,
  onDeleteLocation,
  onSeedDefaultLocations,
}: AdminDashboardProps) {
  const t = COPY[locale];
  const [tab, setTab] = useState<AdminSubTab>('dashboard');
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpPhone, setNewEmpPhone] = useState('');
  const [newEmpPassword, setNewEmpPassword] = useState(() => generateTempPassword(10));
  const [showNewEmpPass, setShowNewEmpPass] = useState(true);
  const [newEmpDept, setNewEmpDept] = useState('Инженерчлэл');
  const [newEmpSalary, setNewEmpSalary] = useState('3000000');
  const [newEmpRemote, setNewEmpRemote] = useState(false);
  const [empBusy, setEmpBusy] = useState(false);
  const [empError, setEmpError] = useState<string | null>(null);
  const [issuedCreds, setIssuedCreds] = useState<{
    name: string;
    phone: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [manualUser, setManualUser] = useState(employees[1]?.id ?? employees[0]?.id ?? '');
  const [manualDate, setManualDate] = useState(() => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10));
  const [manualNote, setManualNote] = useState('');
  const [reqFilter, setReqFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [attEmployeeFilter, setAttEmployeeFilter] = useState<string>('all');
  const [attStatusFilter, setAttStatusFilter] = useState<'all' | 'onTime' | 'late' | 'remote' | 'working'>('all');
  const [attDateFilter, setAttDateFilter] = useState<string>('');
  const [locName, setLocName] = useState('');
  const [locAddress, setLocAddress] = useState('');
  const [locLat, setLocLat] = useState(47.9185);
  const [locLng, setLocLng] = useState(106.9176);
  const [locRadius, setLocRadius] = useState(100);
  const [locBusy, setLocBusy] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const selectedManualUser = manualUser || employees[0]?.id || '';

  const todayStr = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const today = records.filter((r) => r.workDate === todayStr || r.workDate === '2026-12-21');
  const workingNow = today.filter((r) => r.clockOutUtc === null).length;
  const lateToday = today.filter((r) => r.lateMinutes > 0).length;
  const onLeaveToday = requests.filter((r) => r.status === 'approved' && r.type.startsWith('leave_')).length;
  const notInYet = Math.max(0, employees.filter((e) => e.active).length - today.length);

  const sortedRecords = [...records].sort((a, b) =>
    `${b.workDate}T${b.clockInUtc}`.localeCompare(`${a.workDate}T${a.clockInUtc}`),
  );

  const filteredAttendance = sortedRecords.filter((r) => {
    if (attEmployeeFilter !== 'all' && r.userId !== attEmployeeFilter) return false;
    if (attDateFilter && r.workDate !== attDateFilter) return false;
    if (attStatusFilter === 'late' && r.lateMinutes <= 0) return false;
    if (attStatusFilter === 'onTime' && r.lateMinutes > 0) return false;
    if (attStatusFilter === 'remote' && !r.isRemote) return false;
    if (attStatusFilter === 'working' && r.clockOutUtc !== null) return false;
    return true;
  });

  const handleExportAttendanceCsv = () => {
    downloadCsv('bgc_time_attendance_2026_12.csv', [
      ['Date', 'Code', 'Employee', 'Department', 'Clock In', 'Clock Out', 'Worked Hours', 'Late Mins', 'Geofence', 'Remote', 'Source', 'Notes'],
      ...filteredAttendance.map((r) => {
        const emp = employees.find((e) => e.id === r.userId);
        return [
          r.workDate,
          emp?.code ?? '',
          emp?.fullName ?? r.userId,
          emp?.department ?? '',
          formatUbTime(r.clockInUtc),
          r.clockOutUtc ? formatUbTime(r.clockOutUtc) : 'Open',
          (r.workedMinutes / 60).toFixed(2),
          r.lateMinutes,
          r.insideGeofence ? 'Inside' : 'Outside',
          r.isRemote ? 'Yes' : 'No',
          r.source,
          r.notes ?? '',
        ];
      }),
    ]);
  };

  // Check-in markers for live map

  // Department hours for chart
  const deptHours = Array.from(new Set(employees.map((e) => e.department))).map((dept) => {
    const deptIds = new Set(employees.filter((e) => e.department === dept).map((e) => e.id));
    const hrs =
      records
        .filter((r) => deptIds.has(r.userId))
        .reduce((s, r) => s + r.workedMinutes, 0) / 60;
    return { dept, hours: Math.max(hrs, deptIds.size * 12) };
  });
  const maxHours = Math.max(1, ...deptHours.map((d) => d.hours));

  const payrollRows = employees.map((emp) => {
    const empRecs = records.filter((r) => r.userId === emp.id);
    const lateMins = empRecs.reduce((s, r) => s + r.lateMinutes, 0);
    const otHours = empRecs.reduce((s, r) => s + r.overtimeMinutes, 0) / 60;
    const p = computePayroll(
      emp.baseSalary,
      settings.standardMonthlyHours + otHours,
      otHours,
      lateMins,
      emp.allowances,
      settings,
    );
    return { emp, lateMins, otHours, ...p };
  });

  const handleExportCsv = () => {
    downloadCsv('bgc_time_payroll_2026_12.csv', [
      ['Code', 'Employee', 'Department', 'Gross MNT', 'NDSh MNT', 'HHOAT MNT', 'Net MNT'],
      ...payrollRows.map((r) => [
        r.emp.code,
        r.emp.fullName,
        r.emp.department,
        r.grossPay,
        r.socialInsurance,
        r.incomeTax,
        r.netPay,
      ]),
    ]);
  };

  const filteredReqs = requests.filter((r) => reqFilter === 'all' || r.status === reqFilter);

  const tabs: { id: AdminSubTab; label: string }[] = [
    { id: 'dashboard', label: locale === 'mn' ? 'Хяналт' : 'Overview' },
    { id: 'attendance', label: locale === 'mn' ? 'Ажилчдын ирц' : 'Employee Attendance' },
    { id: 'employees', label: t.employees },
    { id: 'requests', label: t.requestsInbox },
    { id: 'reports', label: t.reportsPayroll },
    { id: 'locations', label: t.locationsAndShifts },
    { id: 'settings', label: t.orgSettings },
  ];

  const renderAttendanceTable = () => (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {locale === 'mn' ? 'Ажилчдын ирцийн бүртгэл' : 'Employee Attendance Records'} ({filteredAttendance.length})
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {locale === 'mn'
              ? 'Огноо, ажилтан, төлөвөөр шүүж CSV хэлбэрээр татна'
              : 'Filter by employee, date, or status and export to CSV'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 no-print">
          <select
            value={attEmployeeFilter}
            onChange={(e) => setAttEmployeeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="all">{locale === 'mn' ? 'Бүх ажилчид' : 'All employees'}</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>{e.fullName}</option>
            ))}
          </select>
          <select
            value={attStatusFilter}
            onChange={(e) => setAttStatusFilter(e.target.value as 'all' | 'onTime' | 'late' | 'remote' | 'working')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
          >
            <option value="all">{locale === 'mn' ? 'Бүх төлөв' : 'All statuses'}</option>
            <option value="working">{t.workingNow}</option>
            <option value="onTime">{t.onTime}</option>
            <option value="late">{t.late}</option>
            <option value="remote">{t.remote}</option>
          </select>
          <input
            type="date"
            value={attDateFilter}
            onChange={(e) => setAttDateFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono-num"
          />
          {attDateFilter && (
            <button
              onClick={() => setAttDateFilter('')}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white underline"
            >
              {locale === 'mn' ? 'Цэвэрлэх' : 'Clear'}
            </button>
          )}
          <button
            onClick={handleExportAttendanceCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            {t.exportCsv}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        {filteredAttendance.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {locale === 'mn' ? 'Тохирох ирцийн бүртгэл олдсонгүй.' : 'No attendance records match the current filters.'}
          </div>
        ) : (
          <table className="w-full text-sm text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Огноо' : 'Date'}</th>
                <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Ажилтан' : 'Employee'}</th>
                <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Оролт / Гаралт' : 'In / Out'}</th>
                <th className="px-5 py-3 font-medium text-right">{t.hoursWorked}</th>
                <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Төлөв' : 'Status'}</th>
                <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Байршил / Эх үүсвэр' : 'Location / Source'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAttendance.map((r) => {
                const emp = employees.find((e) => e.id === r.userId);
                return (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {r.workDate}
                    </td>
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {emp?.fullName ?? r.userId}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {emp?.code} · {emp?.department}
                      </div>
                    </td>
                    <td className="px-5 py-3 font-mono-num text-xs whitespace-nowrap text-slate-800 dark:text-slate-200">
                      {formatUbTime(r.clockInUtc)} –{' '}
                      {r.clockOutUtc ? formatUbTime(r.clockOutUtc) : (
                        <span className="text-emerald-700 dark:text-emerald-400 font-sans font-medium">
                          {t.workingNow}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 font-mono-num text-xs text-right font-semibold">
                      {r.clockOutUtc ? `${(r.workedMinutes / 60).toFixed(1)}h` : '—'}
                    </td>
                    <td className="px-5 py-3 text-xs whitespace-nowrap">
                      <span
                        className={
                          r.lateMinutes > 0
                            ? 'text-amber-700 dark:text-amber-400 font-semibold'
                            : r.earlyLeaveMinutes > 0
                            ? 'text-orange-700 dark:text-orange-400 font-semibold'
                            : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        }
                      >
                        {r.lateMinutes > 0
                          ? `${t.late} (+${r.lateMinutes}м)`
                          : r.earlyLeaveMinutes > 0
                          ? `${t.earlyLeave} (-${r.earlyLeaveMinutes}м)`
                          : t.onTime}
                      </span>
                      {r.overtimeMinutes > 0 && (
                        <span className="text-blue-600 dark:text-blue-400 ml-1.5 font-mono-num">
                          · OT +{r.overtimeMinutes}м
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500 dark:text-slate-400">
                      <div>
                        {r.insideGeofence ? t.insideGeofence : r.isRemote ? t.remote : (locale === 'mn' ? 'Бүсээс гадуур' : 'Outside')}
                        {r.isMockLocation ? ' · MOCK GPS' : ''}
                        {r.pendingSync ? ` · ${t.pendingSync}` : ''}
                      </div>
                      <div className="font-mono-num text-[11px] opacity-75">
                        {r.source} · {r.inLat.toFixed(4)}, {r.inLng.toFixed(4)}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Sub-navigation tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl overflow-x-auto no-print">
        {tabs.map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              tab === item.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: t.workingNow, value: workingNow },
              { label: t.notInYet, value: notInYet },
              { label: t.late, value: lateToday },
              { label: t.onLeaveToday, value: onLeaveToday },
            ].map((k) => (
              <div
                key={k.label}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
                <div className="font-mono-num text-3xl font-bold text-slate-900 dark:text-white mt-1">
                  {k.value}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Interactive Ulaanbaatar Geofence Map */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {t.liveMap}
                </h3>
                <button
                  onClick={() => setTab('locations')}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {locale === 'mn' ? '+ Ажлын байршил нэмэх (100м)' : '+ Add job location (100m)'}
                </button>
              </div>
              <GeofenceMap
                locations={locations}
                attendancePins={today.map((r) => {
                  const emp = employees.find((e) => e.id === r.userId);
                  return {
                    lat: r.inLat,
                    lng: r.inLng,
                    label: `${emp?.fullName ?? 'Employee'} · ${formatUbTime(r.clockInUtc)}`,
                    inside: r.insideGeofence,
                  };
                })}
                center={[locations[0]?.lat ?? 47.9185, locations[0]?.lng ?? 106.9176]}
                zoom={14}
                heightClass="h-64"
              />
            </div>

            {/* Today's Live Roster Status */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {locale === 'mn' ? 'Өнөөдрийн ажилчдын төлөв' : "Today's Roster Status"}
                </h3>
                <button
                  onClick={() => setTab('attendance')}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {locale === 'mn' ? 'Бүх ирцийг харах' : 'View all'}
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {employees.map((emp) => {
                  const rec = today.find((r) => r.userId === emp.id);
                  const statusLabel = !rec
                    ? t.notInYet
                    : rec.lateMinutes > 0
                    ? `${t.late} (+${rec.lateMinutes}м)`
                    : rec.isRemote
                    ? `${t.workingNow} · ${t.remote}`
                    : t.workingNow;
                  const statusCls = !rec
                    ? 'text-slate-500 dark:text-slate-400'
                    : rec.lateMinutes > 0
                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                    : 'text-emerald-700 dark:text-emerald-400 font-medium';
                  return (
                    <div key={emp.id} className="py-3 flex items-center justify-between text-sm">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-white">
                          {emp.fullName}
                        </div>
                        <div className={`text-xs ${statusCls}`}>
                          {statusLabel}
                        </div>
                      </div>
                      <div className="font-mono-num text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {rec ? formatUbTime(rec.clockInUtc) : '—'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Full Employee Attendance Table right below Overview */}
          {renderAttendanceTable()}

          {/* Audit Log */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {t.auditLog}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedManualUser}
                  onChange={(e) => setManualUser(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.fullName}</option>
                  ))}
                </select>
                <input
                  type="date"
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono-num"
                />
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder={t.reason}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <button
                  onClick={() => {
                    if (!manualNote.trim() || !selectedManualUser) return;
                    onManualAddRecord(selectedManualUser, manualDate, manualNote.trim());
                    setManualNote('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium whitespace-nowrap"
                >
                  {t.manualEntry}
                </button>
              </div>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {auditLogs.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-4">
                  <span className="text-slate-700 dark:text-slate-300">
                    <strong>{a.actor}</strong> · {a.detail}
                  </span>
                  <span className="font-mono-num text-slate-400 shrink-0">
                    {formatUbTime(a.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'attendance' && (
        <div className="space-y-6">
          {renderAttendanceTable()}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
              {t.manualEntry}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={selectedManualUser}
                onChange={(e) => setManualUser(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>{e.fullName}</option>
                ))}
              </select>
              <input
                type="date"
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
              />
              <input
                type="text"
                value={manualNote}
                onChange={(e) => setManualNote(e.target.value)}
                placeholder={t.reason}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <button
                onClick={() => {
                  if (!manualNote.trim() || !selectedManualUser) return;
                  onManualAddRecord(selectedManualUser, manualDate, manualNote.trim());
                  setManualNote('');
                }}
                className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
              >
                {t.manualEntry}
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'employees' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {t.addEmployee}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {locale === 'mn'
                  ? 'Ажилтанд нэвтрэх утасны дугаар болон анхны нууц үг олгоно. Нууц үг өгөгдлийн санд хадгалагдахгүй.'
                  : 'Create an employee login with a phone number and initial password. Passwords are not stored in Firestore.'}
              </p>
            </div>

            {empError && (
              <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 break-words">
                {empError}
              </div>
            )}

            {issuedCreds && (
              <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5 text-emerald-900 dark:text-emerald-200">
                  <div className="font-semibold">
                    {locale === 'mn'
                      ? `${issuedCreds.name} — нэвтрэх мэдээлэл үүслээ`
                      : `Login created for ${issuedCreds.name}`}
                  </div>
                  <div className="font-mono-num">
                    {locale === 'mn' ? 'Утас' : 'Phone'}: <strong>{issuedCreds.phone}</strong> ·{' '}
                    {locale === 'mn' ? 'Нууц үг' : 'Password'}: <strong>{issuedCreds.password}</strong>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const txt = `BGC Time\nPhone: ${issuedCreds.phone}\nPassword: ${issuedCreds.password}`;
                      void navigator.clipboard?.writeText(txt).then(() => {
                        setCopiedCreds(true);
                        window.setTimeout(() => setCopiedCreds(false), 2000);
                      });
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                  >
                    {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCreds
                      ? locale === 'mn' ? 'Хууллаа' : 'Copied'
                      : locale === 'mn' ? 'Хуулах' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIssuedCreds(null)}
                    className="px-2 py-1.5 text-emerald-800 dark:text-emerald-200 hover:underline"
                  >
                    {locale === 'mn' ? 'Хаах' : 'Dismiss'}
                  </button>
                </div>
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setEmpError(null);
                if (!newEmpName.trim()) {
                  setEmpError(locale === 'mn' ? 'Овог нэр оруулна уу.' : 'Enter the employee full name.');
                  return;
                }
                if (!isValidPhoneInput(newEmpPhone)) {
                  setEmpError(
                    locale === 'mn'
                      ? 'Зөв утасны дугаар оруулна уу (жнь: 99112233).'
                      : 'Enter a valid phone number (8-15 digits).',
                  );
                  return;
                }
                if (newEmpPassword.length < 6) {
                  setEmpError(
                    locale === 'mn'
                      ? 'Нууц үг дор хаяж 6 тэмдэгт байх ёстой.'
                      : 'Password must be at least 6 characters.',
                  );
                  return;
                }
                setEmpBusy(true);
                const issuedName = newEmpName.trim();
                const issuedPass = newEmpPassword;
                const formattedPhone = formatPhoneDisplay(newEmpPhone);
                try {
                  const res = await onAddEmployee({
                    code: `BGC-${String(employees.length + 1).padStart(3, '0')}`,
                    fullName: issuedName,
                    email: '',
                    phone: formattedPhone,
                    position: locale === 'mn' ? 'Мэргэжилтэн' : 'Specialist',
                    department: newEmpDept,
                    role: 'employee',
                    baseSalary: Number(newEmpSalary) || 2500000,
                    allowances: 200000,
                    remoteAllowed: newEmpRemote,
                    leaveBalance: 15,
                    active: true,
                    shiftId: shifts[0]?.id ?? 'shift-day',
                    initialPassword: issuedPass,
                  });
                  if (!res.ok) {
                    setEmpError(res.message || 'Failed to create employee account.');
                    return;
                  }
                  setIssuedCreds({
                    name: issuedName,
                    phone: res.phone || formattedPhone,
                    password: issuedPass,
                  });
                  setCopiedCreds(false);
                  setNewEmpName('');
                  setNewEmpPhone('');
                  setNewEmpRemote(false);
                  setNewEmpPassword(generateTempPassword(10));
                } finally {
                  setEmpBusy(false);
                }
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  value={newEmpName}
                  onChange={(e) => setNewEmpName(e.target.value)}
                  required
                  placeholder={locale === 'mn' ? 'Овог нэр' : 'Full name'}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  type="tel"
                  inputMode="tel"
                  value={newEmpPhone}
                  onChange={(e) => setNewEmpPhone(e.target.value)}
                  required
                  placeholder={locale === 'mn' ? 'Утас (жнь: 99112233)' : 'Phone (e.g. 99112233)'}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                />
                <div className="relative flex items-center">
                  <input
                    type={showNewEmpPass ? 'text' : 'password'}
                    value={newEmpPassword}
                    onChange={(e) => setNewEmpPassword(e.target.value)}
                    required
                    minLength={6}
                    placeholder={locale === 'mn' ? 'Анхны нууц үг' : 'Initial password'}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-16 py-2 text-sm font-mono-num"
                  />
                  <div className="absolute right-2 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShowNewEmpPass((s) => !s)}
                      aria-label="Toggle password visibility"
                      className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showNewEmpPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewEmpPassword(generateTempPassword(10))}
                      title={locale === 'mn' ? 'Шинэ нууц үг үүсгэх' : 'Generate password'}
                      className="p-1 text-blue-600 dark:text-blue-400 hover:text-blue-700"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <select
                  value={newEmpDept}
                  onChange={(e) => setNewEmpDept(e.target.value)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="Инженерчлэл">Инженерчлэл</option>
                  <option value="Санхүү">Санхүү</option>
                  <option value="Үйл ажиллагаа">Үйл ажиллагаа</option>
                </select>
                <input
                  value={newEmpSalary}
                  onChange={(e) => setNewEmpSalary(e.target.value)}
                  type="number"
                  placeholder={t.baseSalary}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={newEmpRemote}
                    onChange={(e) => setNewEmpRemote(e.target.checked)}
                    className="w-4 h-4 accent-blue-600"
                  />
                  {locale === 'mn'
                    ? '100м бүсээс гадуур зайнаас ирц бүртгэх зөвшөөрөл'
                    : 'Allow remote clock-in outside 100m geofence'}
                </label>

                <button
                  type="submit"
                  disabled={empBusy}
                  className="px-4 h-10 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  {empBusy
                    ? locale === 'mn' ? 'Үүсгэж байна...' : 'Creating...'
                    : t.addEmployee}
                </button>
              </div>
            </form>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">ID</th>
                  <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Нэр' : 'Name'}</th>
                  <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Утас' : 'Phone'}</th>
                  <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Хэлтэс' : 'Department'}</th>
                  <th className="px-5 py-3 font-medium text-right">{t.baseSalary}</th>
                  <th className="px-5 py-3 font-medium text-right">{t.remote}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {employees.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-500">{e.code}</td>
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">{e.fullName}</div>
                      <div className="text-xs text-slate-500">{e.position}</div>
                    </td>
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-600 dark:text-slate-300">
                      {e.phone || '—'}
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{e.department}</td>
                    <td className="px-5 py-3 font-mono-num text-right">{formatMnt(e.baseSalary)}</td>
                    <td className="px-5 py-3 text-right">
                      <button
                        onClick={() => onToggleRemote(e.id)}
                        className={`text-xs font-medium underline ${
                          e.remoteAllowed
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {e.remoteAllowed
                          ? locale === 'mn' ? 'Зөвшөөрсөн' : 'Allowed'
                          : locale === 'mn' ? 'Үгүй' : 'No'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'requests' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['all', 'pending', 'approved', 'rejected'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setReqFilter(s)}
                  className={`px-3 py-1 text-xs font-medium rounded-md ${
                    reqFilter === s
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {s === 'all' ? (locale === 'mn' ? 'Бүгд' : 'All') : REQUEST_STATUS_LABELS[s][locale]}
                </button>
              ))}
            </div>
            <button
              onClick={onBulkApprove}
              className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              {t.bulkApprove}
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredReqs.map((req) => {
              const emp = employees.find((e) => e.id === req.userId);
              return (
                <div key={req.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {emp?.fullName ?? req.userId} · {REQUEST_TYPE_LABELS[req.type][locale]}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                      {req.startDate} → {req.endDate} · {req.reason}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {req.status === 'pending' ? (
                      <>
                        <button
                          onClick={() => onDecideRequest(req.id, 'approved', locale === 'mn' ? 'Зөвшөөрсөн' : 'Approved')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {t.approve}
                        </button>
                        <button
                          onClick={() => onDecideRequest(req.id, 'rejected', locale === 'mn' ? 'Татгалзсан' : 'Rejected')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        >
                          <X className="w-3.5 h-3.5" />
                          {t.reject}
                        </button>
                      </>
                    ) : (
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {REQUEST_STATUS_LABELS[req.status][locale]}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'reports' && (
        <div className="space-y-6">
          {/* Hours per Department SVG Chart */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {locale === 'mn' ? 'Хэлтсээр ажилласан цаг' : 'Hours by Department'}
              </h3>
              <div className="flex items-center gap-2 no-print">
                <button
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t.exportCsv}
                </button>
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {t.printPdf}
                </button>
              </div>
            </div>
            <div className="space-y-3">
              {deptHours.map((d) => (
                <div key={d.dept} className="grid grid-cols-12 items-center gap-3 text-sm">
                  <div className="col-span-4 sm:col-span-3 text-slate-700 dark:text-slate-300 truncate">
                    {d.dept}
                  </div>
                  <div className="col-span-6 sm:col-span-7 h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full"
                      style={{ width: `${Math.round((d.hours / maxHours) * 100)}%` }}
                    />
                  </div>
                  <div className="col-span-2 text-right font-mono-num text-xs font-semibold">
                    {d.hours.toFixed(1)}h
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Payroll Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Ажилтан' : 'Employee'}</th>
                  <th className="px-5 py-3 font-medium text-right">{locale === 'mn' ? 'Нийт' : 'Gross'}</th>
                  <th className="px-5 py-3 font-medium text-right">{t.ndsh}</th>
                  <th className="px-5 py-3 font-medium text-right">{t.hhoat}</th>
                  <th className="px-5 py-3 font-medium text-right">{t.netPay}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {payrollRows.map((r) => (
                  <tr key={r.emp.id}>
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">{r.emp.fullName}</div>
                      <div className="text-xs text-slate-500">{r.emp.department}</div>
                    </td>
                    <td className="px-5 py-3 font-mono-num text-right">{formatMnt(r.grossPay)}</td>
                    <td className="px-5 py-3 font-mono-num text-right text-slate-500">-{formatMnt(r.socialInsurance)}</td>
                    <td className="px-5 py-3 font-mono-num text-right text-slate-500">-{formatMnt(r.incomeTax)}</td>
                    <td className="px-5 py-3 font-mono-num text-right font-bold text-blue-600 dark:text-blue-400">
                      {formatMnt(r.netPay)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'locations' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {locale === 'mn' ? 'Газрын зураг дээр ажлын байршил сонгох' : 'Click the map to place a job location'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {locale === 'mn'
                    ? 'Зураг дээр дарж цэг тавина. Ажилчид сонгосон 100м бүс дотор ирц бүртгэнэ.'
                    : 'Click any point on the map to set coordinates. Employees can clock in inside the 100m radius.'}
                </p>
              </div>
              <GeofenceMap
                locations={locations}
                draftPin={{ lat: locLat, lng: locLng, radiusMeters: locRadius }}
                center={[locLat, locLng]}
                zoom={15}
                heightClass="h-80"
                onMapClick={(lat, lng) => {
                  setLocLat(lat);
                  setLocLng(lng);
                }}
              />
              <div className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                Lat: {locLat.toFixed(6)} · Lng: {locLng.toFixed(6)} · Radius: {locRadius}m
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!locName.trim()) return;
                setLocBusy(true);
                setLocError(null);
                try {
                  await onAddLocation({
                    name: locName.trim(),
                    address: locAddress.trim() || 'Ulaanbaatar',
                    lat: locLat,
                    lng: locLng,
                    radiusMeters: Math.max(20, Math.min(5000, Number(locRadius) || 100)),
                  });
                  setLocName('');
                  setLocAddress('');
                  setLocRadius(100);
                } catch (err) {
                  setLocError(err instanceof Error ? err.message : 'Failed to save location');
                } finally {
                  setLocBusy(false);
                }
              }}
              className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
            >
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {locale === 'mn' ? 'Шинэ ажлын байршил нэмэх' : 'Add Job Location'}
              </h3>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {locale === 'mn' ? 'Байршлын нэр' : 'Location name'}
                </label>
                <input
                  value={locName}
                  onChange={(e) => setLocName(e.target.value)}
                  required
                  placeholder={locale === 'mn' ? 'Жнь: BGC Төв оффис' : 'e.g. BGC HQ Site'}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {locale === 'mn' ? 'Хаяг' : 'Address'}
                </label>
                <input
                  value={locAddress}
                  onChange={(e) => setLocAddress(e.target.value)}
                  placeholder={locale === 'mn' ? 'СБД, 8-р хороо...' : 'District, street...'}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Lat</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={locLat}
                    onChange={(e) => setLocLat(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Lng</label>
                  <input
                    type="number"
                    step="0.000001"
                    value={locLng}
                    onChange={(e) => setLocLng(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">
                    {locale === 'mn' ? 'Радиус (м)' : 'Radius (m)'}
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={5000}
                    value={locRadius}
                    onChange={(e) => setLocRadius(Number(e.target.value) || 100)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-xs font-mono-num"
                  />
                </div>
              </div>
              {locError && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 break-words">
                  {locError}
                </div>
              )}
              <button
                type="submit"
                disabled={locBusy}
                className="w-full h-10 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                {locBusy
                  ? locale === 'mn' ? 'Хадгалж байна...' : 'Saving...'
                  : locale === 'mn' ? 'Байршил хадгалах' : 'Save Job Location'}
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
                {locale === 'mn' ? 'Зөвшөөрөгдсөн байршлууд' : 'Work Locations (Geofences)'} ({locations.length})
              </h3>
              {locations.length === 0 ? (
                <div className="space-y-3 text-sm text-slate-500 dark:text-slate-400">
                  <p>
                    {locale === 'mn' ? 'Одоогоор ажлын байршил нэмээгүй байна.' : 'No job locations added yet.'}
                  </p>
                  {onSeedDefaultLocations && (
                    <button
                      type="button"
                      onClick={() => void onSeedDefaultLocations()}
                      className="px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-950/70 transition-colors"
                    >
                      {locale === 'mn'
                        ? 'Жишиг 2 байршил нэмэх (100м)'
                        : 'Add 2 default Ulaanbaatar sites (100m)'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {locations.map((l) => (
                    <div key={l.id} className="py-3 flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-white">{l.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{l.address}</div>
                        <div className="text-xs font-mono-num text-slate-400 mt-0.5">
                          {l.lat.toFixed(5)}, {l.lng.toFixed(5)} · {l.radiusMeters}m
                        </div>
                      </div>
                      <button
                        onClick={() => onDeleteLocation(l.id)}
                        aria-label={`Delete ${l.name}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
                {locale === 'mn' ? 'Ээлжийн загварууд' : 'Shift Templates'}
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {shifts.map((s) => (
                  <div key={s.id} className="py-3 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-medium text-slate-900 dark:text-white">{s.name}</div>
                      <div className="text-xs text-slate-500">
                        {s.breakMinutes}м {t.breakMin} · {s.graceMinutes}м {t.graceMin}
                      </div>
                    </div>
                    <div className="font-mono-num text-sm font-semibold">
                      {s.startTime} – {s.endTime}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.orgSettings}
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {locale === 'mn' ? 'Хүлцэх минут' : 'Grace minutes'}
                </label>
                <input
                  type="number"
                  value={settings.graceMinutes}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, graceMinutes: Number(e.target.value) || 0 })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {locale === 'mn' ? 'Илүү цаг итгэлцүүр' : 'Overtime multiplier'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={settings.overtimeMultiplier}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      overtimeMultiplier: Number(e.target.value) || 1.5,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                />
              </div>
            </div>
            <label className="flex items-center justify-between text-sm py-2">
              <span>{locale === 'mn' ? 'Ирц бүртгэхэд селфи шаардах' : 'Require selfie at clock-in'}</span>
              <input
                type="checkbox"
                checked={settings.selfieRequired}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, selfieRequired: e.target.checked })
                }
                className="w-4 h-4 accent-blue-600"
              />
            </label>
            <label className="flex items-center justify-between text-sm py-2">
              <span>{locale === 'mn' ? 'Байршлын хатуу хяналт' : 'Strict geofence enforcement'}</span>
              <input
                type="checkbox"
                checked={settings.geofenceStrict}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, geofenceStrict: e.target.checked })
                }
                className="w-4 h-4 accent-blue-600"
              />
            </label>
            <div className="text-xs text-slate-500">
              {locale === 'mn' ? 'Цагийн бүс' : 'Timezone'}: <span className="font-mono-num">{settings.timezone}</span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.postAnnouncement}
            </h3>
            <input
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder={locale === 'mn' ? 'Гарчиг' : 'Title'}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
            <textarea
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              rows={3}
              placeholder={locale === 'mn' ? 'Мэдэгдлийн агуулга...' : 'Message...'}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
            <button
              onClick={() => {
                if (!annTitle.trim() || !annBody.trim()) return;
                onPostAnnouncement(annTitle.trim(), annBody.trim());
                setAnnTitle('');
                setAnnBody('');
              }}
              className="w-full h-10 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
            >
              {t.postAnnouncement}
            </button>
            <div className="pt-2 text-xs text-slate-500">
              {announcements.length} {locale === 'mn' ? 'зарлал нийтлэгдсэн' : 'announcements posted'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
