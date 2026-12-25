import { type ReactNode, ChangeEvent, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  Printer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  formatPhoneDisplay,
  generateTempPassword,
  isValidPhoneInput,
} from '../lib/firebase';
import {
  SalaryImportPreview,
  SalaryImportRow,
  exportPayrollWorkbook,
  parsePayrollWorkbook,
} from '../lib/payrollExcel';
import { currentAttendance, findShift } from '../lib/shifts';
import {
  Announcement,
  AttendanceRecord,
  AuditEntry,
  COPY,
  DEPARTMENTS,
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
import { PatrolAdmin } from './PatrolAdmin';

type AdminSubTab =
  | 'checkins'
  | 'dashboard'
  | 'attendance'
  | 'employees'
  | 'requests'
  | 'reports'
  | 'locations'
  | 'patrols'
  | 'settings';

interface AdminDashboardProps {
  checkinBoard?: ReactNode;
  locale: Locale;
  isAdmin: boolean;
  userRole: 'employee' | 'manager' | 'finance' | 'admin';
  currentUserId: string;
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
  onUpdateEmployee: (
    empId: string,
    updates: {
      fullName: string;
      department: string;
      position: string;
      role: 'employee' | 'manager' | 'finance' | 'admin';
      baseSalary: number;
      allowances: number;
      leaveBalance: number;
      remoteAllowed: boolean;
      active: boolean;
      phone: string;
      workLocationIds: string[];
      shiftId: string | null;
    },
  ) => Promise<{ ok: boolean; message?: string }>;
  onImportSalaries: (
    updates: SalaryImportRow[],
  ) => Promise<{ ok: boolean; updated: number; message?: string }>;
  onToggleRemote: (empId: string) => void;
  onDecideRequest: (id: string, status: 'approved' | 'rejected', comment: string) => void;
  onBulkApprove: () => void;
  onPostAnnouncement: (title: string, body: string) => void;
  onUpdateSettings: (next: OrgSettings) => void;
  onManualAddRecord: (userId: string, workDate: string, note: string) => void;
  onAddLocation: (loc: { name: string; address: string; lat: number; lng: number; radiusMeters: number }) => Promise<void> | void;
  onDeleteLocation: (id: string) => Promise<void> | void;
  onSeedDefaultLocations?: () => Promise<void> | void;
  onAudit: (entity: string, action: string, detail: string) => Promise<void>;
}

export function AdminDashboard({
  checkinBoard,
  locale,
  isAdmin,
  userRole,
  currentUserId,
  employees,
  records,
  requests,
  locations,
  shifts,
  announcements,
  auditLogs,
  settings,
  onAddEmployee,
  onUpdateEmployee,
  onImportSalaries,
  onToggleRemote,
  onDecideRequest,
  onBulkApprove,
  onPostAnnouncement,
  onUpdateSettings,
  onManualAddRecord,
  onAddLocation,
  onDeleteLocation,
  onSeedDefaultLocations,
  onAudit,
}: AdminDashboardProps) {
  const isFinance = !isAdmin && userRole === 'finance';
  const canExportPayrollExcel = isAdmin || userRole === 'finance';
  const canEditPayroll = isFinance;
  const t = COPY[locale];
  const [tab, setTab] = useState<AdminSubTab>(isFinance ? 'reports' : 'dashboard');
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpPhone, setNewEmpPhone] = useState('');
  const [newEmpPassword, setNewEmpPassword] = useState(() => generateTempPassword(10));
  const [showNewEmpPass, setShowNewEmpPass] = useState(true);
  const [newEmpDept, setNewEmpDept] = useState<string>(DEPARTMENTS[0]);
  const [newEmpRole, setNewEmpRole] = useState<'employee' | 'manager' | 'finance' | 'admin'>('employee');
  const [newEmpSalary, setNewEmpSalary] = useState('3000000');
  const [newEmpRemote, setNewEmpRemote] = useState(false);
  const [newEmpShiftId, setNewEmpShiftId] = useState('');
  const [newEmpLocationIds, setNewEmpLocationIds] = useState<string[]>([]);
  const [empBusy, setEmpBusy] = useState(false);
  const [empError, setEmpError] = useState<string | null>(null);
  const [issuedCreds, setIssuedCreds] = useState<{
    name: string;
    phone: string;
    password: string;
    role: 'employee' | 'manager' | 'finance' | 'admin';
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [editingEmp, setEditingEmp] = useState<{
    id: string;
    fullName: string;
    position: string;
    department: string;
    role: 'employee' | 'manager' | 'finance' | 'admin';
    baseSalary: number;
    allowances: number;
    leaveBalance: number;
    remoteAllowed: boolean;
    active: boolean;
    phone: string;
    workLocationIds: string[];
    shiftId: string | null;
  } | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const [excelBusy, setExcelBusy] = useState(false);
  const [excelFeedback, setExcelFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [importPreview, setImportPreview] = useState<SalaryImportPreview | null>(null);
  const [editingSalary, setEditingSalary] = useState<{
    emp: Employee;
    lateMins: number;
    otHours: number;
    baseSalary: string;
    allowances: string;
  } | null>(null);
  const [salaryBusy, setSalaryBusy] = useState(false);
  const [salaryError, setSalaryError] = useState<string | null>(null);

  const toggleLocationId = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const formatEmployeeLocations = (ids?: string[]): string => {
    if (!ids || ids.length === 0) {
      return locale === 'mn' ? 'Бүх байршил' : 'All locations';
    }
    const matched = locations.filter((l) => ids.includes(l.id)).map((l) => l.name);
    if (matched.length === 0) {
      return locale === 'mn' ? 'Бүх байршил' : 'All locations';
    }
    return matched.join(', ');
  };

  const roleLabel = (role: string) => {
    if (role === 'admin') return locale === 'mn' ? 'Админ' : 'Admin';
    if (role === 'manager') return locale === 'mn' ? 'Менежер' : 'Manager';
    if (role === 'finance') return locale === 'mn' ? 'Санхүү' : 'Finance';
    return locale === 'mn' ? 'Ажилтан' : 'Employee';
  };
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

  const shiftLabel = (s: ShiftTemplate) => `${s.name} (${s.startTime} – ${s.endTime})`;
  const formatEmployeeShift = (shiftId: string | null) => {
    const shift = findShift(shifts, shiftId);
    return shift ? shiftLabel(shift) : '—';
  };

  const today = currentAttendance(records, Date.now(), (userId) =>
    findShift(shifts, employees.find((e) => e.id === userId)?.shiftId),
  );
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

  const handleExportExcel = async () => {
    if (!canExportPayrollExcel) return;
    setExcelFeedback(null);
    setExcelBusy(true);
    try {
      await exportPayrollWorkbook({
        employees,
        records,
        locations,
        settings,
      });
      setExcelFeedback({
        text:
          locale === 'mn'
            ? 'Бүх ажилчдын цалин, ирцийн Excel (.xlsx) файл амжилттай татагдлаа.'
            : 'Excel (.xlsx) payroll workbook exported with all employee data.',
        error: false,
      });
    } catch (err) {
      setExcelFeedback({
        text: err instanceof Error ? err.message : 'Failed to export Excel file.',
        error: true,
      });
    } finally {
      setExcelBusy(false);
    }
  };

  const handleSelectExcelFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEditPayroll) return;
    setExcelFeedback(null);
    setExcelBusy(true);
    try {
      const preview = await parsePayrollWorkbook(file, employees);
      setImportPreview(preview);
    } catch (err) {
      setExcelFeedback({
        text: err instanceof Error ? err.message : 'Failed to read Excel file.',
        error: true,
      });
    } finally {
      setExcelBusy(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || !canEditPayroll) return;
    const toUpdate = importPreview.matched.filter((r) => r.changed);
    if (toUpdate.length === 0) {
      setImportPreview(null);
      setExcelFeedback({
        text: locale === 'mn' ? 'Өөрчлөгдсөн цалингийн утга алга байна.' : 'No salary changes detected.',
        error: false,
      });
      return;
    }
    setExcelBusy(true);
    try {
      const res = await onImportSalaries(toUpdate);
      if (!res.ok) {
        setExcelFeedback({
          text: res.message || 'Failed to apply salary updates.',
          error: true,
        });
        return;
      }
      setImportPreview(null);
      setExcelFeedback({
        text:
          locale === 'mn'
            ? `${res.updated} ажилтны цалингийн мэдээлэл амжилттай шинэчлэгдлээ.`
            : `Updated salary details for ${res.updated} employee(s).`,
        error: false,
      });
    } finally {
      setExcelBusy(false);
    }
  };

  const filteredReqs = requests.filter((r) => reqFilter === 'all' || r.status === reqFilter);

  const tabs: { id: AdminSubTab; label: string }[] = isFinance
    ? [
        { id: 'reports', label: t.reportsPayroll },
        { id: 'dashboard', label: locale === 'mn' ? 'Хяналт' : 'Overview' },
        { id: 'attendance', label: locale === 'mn' ? 'Ажилчдын ирц' : 'Employee Attendance' },
        { id: 'employees', label: t.employees },
      ]
    : [
        { id: 'dashboard', label: locale === 'mn' ? 'Хяналт' : 'Overview' },
        { id: 'checkins', label: locale === 'mn' ? 'Цагийн мэдээ' : 'Hourly Check-ins' },
        { id: 'attendance', label: locale === 'mn' ? 'Ажилчдын ирц' : 'Employee Attendance' },
        { id: 'patrols', label: locale === 'mn' ? 'Эргүүлийн бүртгэл' : 'Patrol records' },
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
          {!isFinance && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {t.addEmployee}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAdmin
                  ? locale === 'mn'
                    ? 'Админ нь админ, менежер, санхүү, ажилтан гэсэн бүх төрлийн бүртгэл үүсгэж, засах боломжтой.'
                    : 'Admins can create and edit admin, manager, finance, and employee accounts. Passwords are not stored in Firestore.'
                  : locale === 'mn'
                  ? 'Менежер зөвхөн ажилтны шинэ бүртгэл үүсгэх боломжтой.'
                  : 'Managers can only create new employee accounts. Passwords are not stored in Firestore.'}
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
                      ? `${issuedCreds.name} (${roleLabel(issuedCreds.role)}) — нэвтрэх мэдээлэл үүслээ`
                      : `Login created for ${issuedCreds.name} (${roleLabel(issuedCreds.role)})`}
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
                      const txt = `BGC Time\nRole: ${roleLabel(issuedCreds.role)}\nPhone: ${issuedCreds.phone}\nPassword: ${issuedCreds.password}`;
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
                  setEmpError(locale === 'mn' ? 'Овог нэр оруулна уу.' : 'Enter the full name.');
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
                const effectiveRole: 'employee' | 'manager' | 'finance' | 'admin' = isAdmin
                  ? newEmpRole
                  : 'employee';
                try {
                  const res = await onAddEmployee({
                    code: `BGC-${String(employees.length + 1).padStart(3, '0')}`,
                    fullName: issuedName,
                    email: '',
                    phone: formattedPhone,
                    position:
                      effectiveRole === 'admin'
                        ? locale === 'mn' ? 'Системийн админ' : 'Admin'
                        : effectiveRole === 'manager'
                        ? locale === 'mn' ? 'Менежер' : 'Manager'
                        : effectiveRole === 'finance'
                        ? locale === 'mn' ? 'Санхүүгийн ажилтан' : 'Accountant'
                        : locale === 'mn' ? 'Мэргэжилтэн' : 'Specialist',
                    department: newEmpDept,
                    role: effectiveRole,
                    baseSalary: Number(newEmpSalary) || 2500000,
                    allowances: 200000,
                    remoteAllowed: newEmpRemote,
                    leaveBalance: 15,
                    active: true,
                    shiftId: newEmpShiftId || null,
                    workLocationIds: newEmpLocationIds,
                    initialPassword: issuedPass,
                  });
                  if (!res.ok) {
                    setEmpError(res.message || 'Failed to create account.');
                    return;
                  }
                  setIssuedCreds({
                    name: issuedName,
                    phone: res.phone || formattedPhone,
                    password: issuedPass,
                    role: effectiveRole,
                  });
                  setCopiedCreds(false);
                  setNewEmpName('');
                  setNewEmpPhone('');
                  setNewEmpRemote(false);
                  setNewEmpLocationIds([]);
                  setNewEmpShiftId('');
                  setNewEmpRole('employee');
                  setNewEmpPassword(generateTempPassword(10));
                } finally {
                  setEmpBusy(false);
                }
              }}
              className="space-y-3"
            >
              <div className={`grid grid-cols-1 sm:grid-cols-2 ${isAdmin ? 'lg:grid-cols-7' : 'lg:grid-cols-6'} gap-3`}>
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
                {isAdmin && (
                  <select
                    value={newEmpRole}
                    onChange={(e) =>
                      setNewEmpRole(
                        e.target.value as 'employee' | 'manager' | 'finance' | 'admin',
                      )
                    }
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="employee">{roleLabel('employee')}</option>
                    <option value="manager">{roleLabel('manager')}</option>
                    <option value="finance">{roleLabel('finance')}</option>
                    <option value="admin">{roleLabel('admin')}</option>
                  </select>
                )}
                <select
                  value={newEmpDept}
                  onChange={(e) => setNewEmpDept(e.target.value)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
                <select
                  value={newEmpShiftId}
                  onChange={(e) => setNewEmpShiftId(e.target.value)}
                  aria-label={locale === 'mn' ? 'Ээлж' : 'Shift'}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="">{locale === 'mn' ? 'Ээлж оноогоогүй' : 'No shift assigned'}</option>
                  {shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {shiftLabel(s)}
                    </option>
                  ))}
                </select>
                <input
                  value={newEmpSalary}
                  onChange={(e) => setNewEmpSalary(e.target.value)}
                  type="number"
                  placeholder={t.baseSalary}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                />
              </div>

              {locations.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {locale === 'mn' ? 'Ажиллах байршлууд' : 'Work locations'}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {newEmpLocationIds.length === 0
                        ? locale === 'mn'
                          ? 'Сонгоогүй бол бүх байршил зөвшөөрөгдөнө'
                          : 'None selected = all locations allowed'
                        : `${newEmpLocationIds.length} ${locale === 'mn' ? 'сонгогдсон' : 'selected'}`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {locations.map((loc) => (
                      <label
                        key={loc.id}
                        className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={newEmpLocationIds.includes(loc.id)}
                          onChange={() =>
                            setNewEmpLocationIds((prev) => toggleLocationId(prev, loc.id))
                          }
                          className="w-4 h-4 accent-blue-600"
                        />
                        <span>{loc.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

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
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">ID</th>
                  <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Нэр' : 'Name'}</th>
                  <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Эрх' : 'Role'}</th>
                  <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Утас' : 'Phone'}</th>
                  <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Хэлтэс' : 'Department'}</th>
                  <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Байршил' : 'Locations'}</th>
                  <th className="px-5 py-3 font-medium">{locale === 'mn' ? 'Ээлж' : 'Shift'}</th>
                  <th className="px-5 py-3 font-medium text-right">{t.baseSalary}</th>
                  <th className="px-5 py-3 font-medium text-right">{t.remote}</th>
                  {isAdmin && (
                    <th className="px-5 py-3 font-medium text-right">
                      {locale === 'mn' ? 'Засах' : 'Edit'}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {employees.map((e) => (
                  <tr
                    key={e.id}
                    className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      !e.active ? 'opacity-60' : ''
                    }`}
                  >
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-500">{e.code}</td>
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {e.fullName}
                        {!e.active && (
                          <span className="ml-2 text-[11px] text-rose-600 dark:text-rose-400">
                            ({locale === 'mn' ? 'Идэвхгүй' : 'Inactive'})
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">{e.position}</div>
                    </td>
                    <td className="px-5 py-3 text-xs font-semibold">
                      <span
                        className={
                          e.role === 'admin'
                            ? 'text-blue-700 dark:text-blue-400'
                            : e.role === 'manager'
                            ? 'text-amber-700 dark:text-amber-400'
                            : e.role === 'finance'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-600 dark:text-slate-300'
                        }
                      >
                        {roleLabel(e.role)}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-mono-num text-xs text-slate-600 dark:text-slate-300">
                      {e.phone || '—'}
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{e.department}</td>
                    <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300 max-w-[200px] truncate" title={formatEmployeeLocations(e.workLocationIds)}>
                      {formatEmployeeLocations(e.workLocationIds)}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {formatEmployeeShift(e.shiftId)}
                    </td>
                    <td className="px-5 py-3 font-mono-num text-right">{formatMnt(e.baseSalary)}</td>
                    <td className="px-5 py-3 text-right">
                      {isAdmin ? (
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
                      ) : (
                        <span className="text-xs text-slate-500">
                          {e.remoteAllowed
                            ? locale === 'mn' ? 'Зөвшөөрсөн' : 'Allowed'
                            : locale === 'mn' ? 'Үгүй' : 'No'}
                        </span>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setEditError(null);
                            setEditingEmp({
                              id: e.id,
                              fullName: e.fullName,
                              position: e.position,
                              department: e.department,
                              role:
                                e.role === 'admin'
                                  ? 'admin'
                                  : e.role === 'manager'
                                  ? 'manager'
                                  : e.role === 'finance'
                                  ? 'finance'
                                  : 'employee',
                              baseSalary: e.baseSalary,
                              allowances: e.allowances,
                              leaveBalance: e.leaveBalance,
                              remoteAllowed: e.remoteAllowed,
                              active: e.active,
                              phone: e.phone,
                              workLocationIds: e.workLocationIds ?? [],
                              shiftId: e.shiftId,
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          {locale === 'mn' ? 'Засах' : 'Edit'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {isAdmin && editingEmp && (
            <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4 no-print">
              <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    {locale === 'mn' ? 'Бүртгэл засах' : 'Edit account'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditingEmp(null)}
                    aria-label="Close"
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {editError && (
                  <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 break-words">
                    {editError}
                  </div>
                )}

                <form
                  onSubmit={async (ev) => {
                    ev.preventDefault();
                    setEditError(null);
                    if (!editingEmp.fullName.trim()) {
                      setEditError(locale === 'mn' ? 'Овог нэр оруулна уу.' : 'Enter a full name.');
                      return;
                    }
                    if (editingEmp.id === currentUserId && editingEmp.role !== 'admin') {
                      setEditError(
                        locale === 'mn'
                          ? 'Өөрийн админ эрхийг бууруулах боломжгүй.'
                          : 'You cannot remove your own admin role.',
                      );
                      return;
                    }
                    if (editingEmp.id === currentUserId && !editingEmp.active) {
                      setEditError(
                        locale === 'mn'
                          ? 'Өөрийн бүртгэлийг идэвхгүй болгох боломжгүй.'
                          : 'You cannot deactivate your own account.',
                      );
                      return;
                    }
                    setEditBusy(true);
                    try {
                      const res = await onUpdateEmployee(editingEmp.id, {
                        ...editingEmp,
                        fullName: editingEmp.fullName.trim(),
                        position: editingEmp.position.trim() || 'Ажилтан',
                        department: editingEmp.department.trim() || DEPARTMENTS[0],
                      });
                      if (!res.ok) {
                        setEditError(res.message || 'Failed to save changes.');
                        return;
                      }
                      setEditingEmp(null);
                    } finally {
                      setEditBusy(false);
                    }
                  }}
                  className="space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">
                        {locale === 'mn' ? 'Овог нэр' : 'Full name'}
                      </label>
                      <input
                        value={editingEmp.fullName}
                        onChange={(ev) =>
                          setEditingEmp({ ...editingEmp, fullName: ev.target.value })
                        }
                        required
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">
                        {locale === 'mn' ? 'Эрх (Role)' : 'Role'}
                      </label>
                      <select
                        value={editingEmp.role}
                        disabled={editingEmp.id === currentUserId}
                        onChange={(ev) =>
                          setEditingEmp({
                            ...editingEmp,
                            role: ev.target.value as 'employee' | 'manager' | 'finance' | 'admin',
                          })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                      >
                        <option value="employee">{roleLabel('employee')}</option>
                        <option value="manager">{roleLabel('manager')}</option>
                        <option value="finance">{roleLabel('finance')}</option>
                        <option value="admin">{roleLabel('admin')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">
                        {locale === 'mn' ? 'Албан тушаал' : 'Position'}
                      </label>
                      <input
                        value={editingEmp.position}
                        onChange={(ev) =>
                          setEditingEmp({ ...editingEmp, position: ev.target.value })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">
                        {locale === 'mn' ? 'Хэлтэс' : 'Department'}
                      </label>
                      <select
                        value={editingEmp.department}
                        onChange={(ev) =>
                          setEditingEmp({ ...editingEmp, department: ev.target.value })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        {!DEPARTMENTS.includes(editingEmp.department as (typeof DEPARTMENTS)[number]) &&
                          editingEmp.department && (
                            <option value={editingEmp.department}>{editingEmp.department}</option>
                          )}
                        {DEPARTMENTS.map((dept) => (
                          <option key={dept} value={dept}>
                            {dept}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">
                        {locale === 'mn' ? 'Утас (бүртгэлийн)' : 'Phone (display/contact)'}
                      </label>
                      <input
                        value={editingEmp.phone}
                        onChange={(ev) =>
                          setEditingEmp({ ...editingEmp, phone: ev.target.value })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">
                        {t.baseSalary}{' '}
                        <span className="text-[11px] text-slate-400">
                          ({locale === 'mn' ? 'Зөвхөн Санхүү' : 'Finance only'})
                        </span>
                      </label>
                      <input
                        type="number"
                        value={editingEmp.baseSalary}
                        disabled
                        readOnly
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/50 px-3 py-2 text-sm font-mono-num text-slate-500 cursor-not-allowed"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">
                        {t.allowances}{' '}
                        <span className="text-[11px] text-slate-400">
                          ({locale === 'mn' ? 'Зөвхөн Санхүү' : 'Finance only'})
                        </span>
                      </label>
                      <input
                        type="number"
                        value={editingEmp.allowances}
                        disabled
                        readOnly
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/50 px-3 py-2 text-sm font-mono-num text-slate-500 cursor-not-allowed"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-shift" className="block text-xs text-slate-500 mb-1">
                        {locale === 'mn' ? 'Ээлж' : 'Shift'}
                      </label>
                      <select
                        id="edit-shift"
                        value={editingEmp.shiftId ?? ''}
                        onChange={(ev) =>
                          setEditingEmp({ ...editingEmp, shiftId: ev.target.value || null })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        <option value="">{locale === 'mn' ? 'Ээлж оноогоогүй' : 'No shift assigned'}</option>
                        {shifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {shiftLabel(s)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">
                        {locale === 'mn' ? 'Ээлжийн амралтын үлдэгдэл' : 'Leave balance (days)'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={editingEmp.leaveBalance}
                        onChange={(ev) =>
                          setEditingEmp({
                            ...editingEmp,
                            leaveBalance: Math.max(0, Math.min(120, Number(ev.target.value) || 0)),
                          })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                      />
                    </div>
                  </div>

                  {locations.length > 0 && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                          {locale === 'mn' ? 'Ажиллах байршлууд' : 'Work locations'}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {editingEmp.workLocationIds.length === 0
                            ? locale === 'mn'
                              ? 'Сонгоогүй бол бүх байршил'
                              : 'None = all locations'
                            : `${editingEmp.workLocationIds.length} ${locale === 'mn' ? 'сонгогдсон' : 'selected'}`}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {locations.map((loc) => (
                          <label
                            key={loc.id}
                            className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={editingEmp.workLocationIds.includes(loc.id)}
                              onChange={() =>
                                setEditingEmp({
                                  ...editingEmp,
                                  workLocationIds: toggleLocationId(
                                    editingEmp.workLocationIds,
                                    loc.id,
                                  ),
                                })
                              }
                              className="w-4 h-4 accent-blue-600"
                            />
                            <span className="truncate">{loc.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-6 pt-1 text-xs text-slate-700 dark:text-slate-300">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={editingEmp.remoteAllowed}
                        onChange={(ev) =>
                          setEditingEmp({ ...editingEmp, remoteAllowed: ev.target.checked })
                        }
                        className="w-4 h-4 accent-blue-600"
                      />
                      {locale === 'mn' ? 'Зайнаас ажиллах' : 'Remote allowed'}
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={editingEmp.id === currentUserId}
                        checked={editingEmp.active}
                        onChange={(ev) =>
                          setEditingEmp({ ...editingEmp, active: ev.target.checked })
                        }
                        className="w-4 h-4 accent-blue-600"
                      />
                      {locale === 'mn' ? 'Идэвхтэй бүртгэл' : 'Active account'}
                    </label>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingEmp(null)}
                      className="px-4 h-10 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium"
                    >
                      {t.cancel}
                    </button>
                    <button
                      type="submit"
                      disabled={editBusy}
                      className="px-5 h-10 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold"
                    >
                      {editBusy
                        ? locale === 'mn' ? 'Хадгалж байна...' : 'Saving...'
                        : locale === 'mn' ? 'Хадгалах' : 'Save changes'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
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
          {excelFeedback && (
            <div
              className={`px-4 py-3 rounded-xl text-xs border flex items-center justify-between gap-3 ${
                excelFeedback.error
                  ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200'
              }`}
            >
              <span>{excelFeedback.text}</span>
              <button
                type="button"
                onClick={() => setExcelFeedback(null)}
                className="underline shrink-0 font-medium"
              >
                {locale === 'mn' ? 'Хаах' : 'Dismiss'}
              </button>
            </div>
          )}

          {/* Hours per Department SVG Chart */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {locale === 'mn' ? 'Хэлтсээр ажилласан цаг' : 'Hours by Department'}
                </h3>
                {canExportPayrollExcel && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {canEditPayroll
                      ? locale === 'mn'
                        ? 'Бүх ажилчдын цалин, ирцийг Excel (.xlsx) хэлбэрээр татаж, цалин засаад буцааж импортлох боломжтой.'
                        : 'Export all employee payroll and attendance data to Excel (.xlsx), edit salaries, and import back.'
                      : locale === 'mn'
                      ? 'Excel (.xlsx) тайлан татах боломжтой. Цалингийн өөрчлөлт, Excel импортыг зөвхөн Санхүүгийн эрхтэй хэрэглэгч хийнэ.'
                      : 'Export payroll reports to Excel (.xlsx). Only Finance accounts can import or modify salary values.'}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 no-print">
                {canExportPayrollExcel && (
                  <button
                    type="button"
                    disabled={excelBusy}
                    onClick={() => void handleExportExcel()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    {locale === 'mn' ? 'Excel татах (.xlsx)' : 'Export Excel (.xlsx)'}
                  </button>
                )}
                {canEditPayroll && (
                  <>
                    <input
                      ref={excelInputRef}
                      type="file"
                      accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      onChange={(e) => void handleSelectExcelFile(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={excelBusy}
                      onClick={() => excelInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {locale === 'mn' ? 'Excel оруулах' : 'Import Excel'}
                    </button>
                  </>
                )}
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
                  <th className="px-5 py-3 font-medium text-right">{locale === 'mn' ? 'Үндсэн цалин' : 'Base Salary'}</th>
                  <th className="px-5 py-3 font-medium text-right">{locale === 'mn' ? 'Нэмэгдэл' : 'Allowances'}</th>
                  <th className="px-5 py-3 font-medium text-right">{locale === 'mn' ? 'Нийт' : 'Gross'}</th>
                  <th className="px-5 py-3 font-medium text-right">{t.ndsh}</th>
                  <th className="px-5 py-3 font-medium text-right">{t.hhoat}</th>
                  <th className="px-5 py-3 font-medium text-right">{t.netPay}</th>
                  <th className="px-5 py-3 font-medium text-right no-print">
                    {locale === 'mn' ? 'Үйлдэл' : 'Action'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {payrollRows.map((r) => (
                  <tr key={r.emp.id}>
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900 dark:text-white">{r.emp.fullName}</div>
                      <div className="text-xs text-slate-500">{r.emp.department}</div>
                    </td>
                    <td className="px-5 py-3 font-mono-num text-right text-slate-700 dark:text-slate-300">
                      {formatMnt(r.emp.baseSalary)}
                    </td>
                    <td className="px-5 py-3 font-mono-num text-right text-slate-600 dark:text-slate-400">
                      {formatMnt(r.emp.allowances)}
                    </td>
                    <td className="px-5 py-3 font-mono-num text-right">{formatMnt(r.grossPay)}</td>
                    <td className="px-5 py-3 font-mono-num text-right text-slate-500">-{formatMnt(r.socialInsurance)}</td>
                    <td className="px-5 py-3 font-mono-num text-right text-slate-500">-{formatMnt(r.incomeTax)}</td>
                    <td className="px-5 py-3 font-mono-num text-right font-bold text-blue-600 dark:text-blue-400">
                      {formatMnt(r.netPay)}
                    </td>
                    <td className="px-5 py-3 text-right no-print">
                      {canEditPayroll ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSalaryError(null);
                            setEditingSalary({
                              emp: r.emp,
                              lateMins: r.lateMins,
                              otHours: r.otHours,
                              baseSalary: String(r.emp.baseSalary),
                              allowances: String(r.emp.allowances),
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          {locale === 'mn' ? 'Засах' : 'Edit'}
                        </button>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-slate-500"
                          title={
                            locale === 'mn'
                              ? 'Зөвхөн Санхүүгийн эрхтэй хэрэглэгч цалин засна'
                              : 'Only Finance accounts can edit salary values'
                          }
                        >
                          <Lock className="w-3 h-3" />
                          {locale === 'mn' ? 'Зөвхөн Санхүү' : 'Finance only'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {canEditPayroll && editingSalary && (() => {
            const parsedBase = Number(editingSalary.baseSalary.trim());
            const parsedAllow = Number(editingSalary.allowances.trim() === '' ? '0' : editingSalary.allowances.trim());
            const validBase = Number.isFinite(parsedBase) && parsedBase >= 0 && parsedBase <= 100000000;
            const validAllow = Number.isFinite(parsedAllow) && parsedAllow >= 0 && parsedAllow <= 50000000;
            const preview = computePayroll(
              validBase ? Math.round(parsedBase) : editingSalary.emp.baseSalary,
              settings.standardMonthlyHours + editingSalary.otHours,
              editingSalary.otHours,
              editingSalary.lateMins,
              validAllow ? Math.round(parsedAllow) : editingSalary.emp.allowances,
              settings,
            );
            return (
              <div
                className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4 no-print"
                onClick={() => !salaryBusy && setEditingSalary(null)}
              >
                <div
                  className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
                  onClick={(ev) => ev.stopPropagation()}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                        {locale === 'mn' ? 'Цалин засах' : 'Edit Salary'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {editingSalary.emp.fullName} · {editingSalary.emp.code} · {editingSalary.emp.department}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={salaryBusy}
                      onClick={() => setEditingSalary(null)}
                      aria-label="Close"
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {salaryError && (
                    <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200">
                      {salaryError}
                    </div>
                  )}

                  <form
                    className="space-y-3"
                    onSubmit={async (ev) => {
                      ev.preventDefault();
                      setSalaryError(null);
                      if (!validBase) {
                        setSalaryError(
                          locale === 'mn'
                            ? 'Үндсэн цалин 0 – 100,000,000 хооронд байх ёстой.'
                            : 'Base salary must be between 0 and 100,000,000 MNT.',
                        );
                        return;
                      }
                      if (!validAllow) {
                        setSalaryError(
                          locale === 'mn'
                            ? 'Нэмэгдэл 0 – 50,000,000 хооронд байх ёстой.'
                            : 'Allowances must be between 0 and 50,000,000 MNT.',
                        );
                        return;
                      }
                      const nextBase = Math.round(parsedBase);
                      const nextAllow = Math.round(parsedAllow);
                      const changed =
                        nextBase !== editingSalary.emp.baseSalary ||
                        nextAllow !== editingSalary.emp.allowances;
                      if (!changed) {
                        setEditingSalary(null);
                        return;
                      }
                      setSalaryBusy(true);
                      try {
                        const res = await onImportSalaries([
                          {
                            empId: editingSalary.emp.id,
                            code: editingSalary.emp.code,
                            fullName: editingSalary.emp.fullName,
                            oldBaseSalary: editingSalary.emp.baseSalary,
                            newBaseSalary: nextBase,
                            oldAllowances: editingSalary.emp.allowances,
                            newAllowances: nextAllow,
                            changed: true,
                          },
                        ]);
                        if (!res.ok) {
                          setSalaryError(
                            res.message ||
                              (locale === 'mn'
                                ? 'Цалин шинэчлэхэд алдаа гарлаа.'
                                : 'Failed to update salary.'),
                          );
                        } else {
                          setExcelFeedback({
                            text:
                              locale === 'mn'
                                ? `${editingSalary.emp.fullName}-ийн цалин шинэчлэгдлээ.`
                                : `Updated salary for ${editingSalary.emp.fullName}.`,
                            error: false,
                          });
                          setEditingSalary(null);
                        }
                      } finally {
                        setSalaryBusy(false);
                      }
                    }}
                  >
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">
                        {locale === 'mn' ? 'Үндсэн цалин (₮)' : 'Base Salary (MNT)'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100000000}
                        step={1000}
                        required
                        value={editingSalary.baseSalary}
                        onChange={(ev) =>
                          setEditingSalary({ ...editingSalary, baseSalary: ev.target.value })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">
                        {locale === 'mn' ? 'Нэмэгдэл (₮)' : 'Allowances (MNT)'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={50000000}
                        step={1000}
                        value={editingSalary.allowances}
                        onChange={(ev) =>
                          setEditingSalary({ ...editingSalary, allowances: ev.target.value })
                        }
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                      />
                    </div>

                    <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 text-xs">
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>{locale === 'mn' ? 'Нийт бодогдсон' : 'Gross Pay'}</span>
                        <span className="font-mono-num">{formatMnt(preview.grossPay)}</span>
                      </div>
                      <div className="flex justify-between text-slate-500">
                        <span>{t.ndsh}</span>
                        <span className="font-mono-num">-{formatMnt(preview.socialInsurance)}</span>
                      </div>
                      <div className="flex justify-between text-slate-500">
                        <span>{t.hhoat}</span>
                        <span className="font-mono-num">-{formatMnt(preview.incomeTax)}</span>
                      </div>
                      <div className="flex justify-between font-semibold text-blue-600 dark:text-blue-400 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                        <span>{t.netPay}</span>
                        <span className="font-mono-num">{formatMnt(preview.netPay)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2">
                      <button
                        type="button"
                        disabled={salaryBusy}
                        onClick={() => setEditingSalary(null)}
                        className="px-4 h-10 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                      >
                        {t.cancel}
                      </button>
                      <button
                        type="submit"
                        disabled={salaryBusy}
                        className="px-5 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                      >
                        {salaryBusy
                          ? locale === 'mn' ? 'Хадгалж байна...' : 'Saving...'
                          : locale === 'mn' ? 'Хадгалах' : 'Save Salary'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            );
          })()}

          {canEditPayroll && importPreview && (
            <div
              className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4 no-print"
              onClick={() => !excelBusy && setImportPreview(null)}
            >
              <div
                className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[85vh] flex flex-col"
                onClick={(ev) => ev.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                      {locale === 'mn' ? 'Excel цалингийн импорт баталгаажуулах' : 'Confirm Salary Excel Import'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {locale === 'mn'
                        ? `Нийт ${importPreview.matched.length} ажилтан таарлаа · ${importPreview.matched.filter((r) => r.changed).length} өөрчлөлт · ${importPreview.skipped.length} алгасагдсан`
                        : `${importPreview.matched.length} matched · ${importPreview.matched.filter((r) => r.changed).length} changed · ${importPreview.skipped.length} skipped`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={excelBusy}
                    onClick={() => setImportPreview(null)}
                    aria-label="Close"
                    className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="overflow-y-auto space-y-4 flex-1">
                  {importPreview.matched.filter((r) => r.changed).length === 0 ? (
                    <div className="px-4 py-6 rounded-xl bg-slate-50 dark:bg-slate-950/50 text-center text-xs text-slate-500">
                      {locale === 'mn'
                        ? 'Одоогийн мэдээллээс өөрчлөгдсөн цалин, нэмэгдэл олдсонгүй.'
                        : 'No changes to Base Salary or Allowances were found in this file.'}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="px-3 py-2 font-medium">{locale === 'mn' ? 'Ажилтан' : 'Employee'}</th>
                            <th className="px-3 py-2 font-medium text-right">{locale === 'mn' ? 'Үндсэн цалин' : 'Base Salary'}</th>
                            <th className="px-3 py-2 font-medium text-right">{locale === 'mn' ? 'Нэмэгдэл' : 'Allowances'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {importPreview.matched
                            .filter((r) => r.changed)
                            .map((r) => (
                              <tr key={r.empId}>
                                <td className="px-3 py-2">
                                  <div className="font-medium text-slate-900 dark:text-white">{r.fullName}</div>
                                  <div className="text-[11px] text-slate-500 font-mono-num">{r.code}</div>
                                </td>
                                <td className="px-3 py-2 text-right font-mono-num">
                                  <span className="text-slate-400 line-through mr-1.5">
                                    {formatMnt(r.oldBaseSalary)}
                                  </span>
                                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                    {formatMnt(r.newBaseSalary)}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-right font-mono-num">
                                  <span className="text-slate-400 line-through mr-1.5">
                                    {formatMnt(r.oldAllowances)}
                                  </span>
                                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                    {formatMnt(r.newAllowances)}
                                  </span>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {importPreview.skipped.length > 0 && (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 space-y-1 text-xs text-amber-800 dark:text-amber-200">
                      <div className="font-semibold">
                        {locale === 'mn' ? 'Алгасагдсан мөрүүд' : 'Skipped rows'} ({importPreview.skipped.length})
                      </div>
                      <ul className="space-y-0.5 text-[11px]">
                        {importPreview.skipped.slice(0, 10).map((s, idx) => (
                          <li key={idx}>
                            #{s.rowNumber} {s.label}: {s.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={excelBusy}
                    onClick={() => setImportPreview(null)}
                    className="px-4 h-10 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    {t.cancel}
                  </button>
                  <button
                    type="button"
                    disabled={excelBusy || importPreview.matched.filter((r) => r.changed).length === 0}
                    onClick={() => void handleConfirmImport()}
                    className="px-5 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    {excelBusy
                      ? locale === 'mn' ? 'Хадгалж байна...' : 'Applying...'
                      : locale === 'mn' ? 'Шинэчлэх' : 'Apply Changes'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'patrols' && !isFinance && (
        <PatrolAdmin
          locale={locale}
          currentUserId={currentUserId}
          employees={employees}
          locations={locations}
          onAudit={onAudit}
        />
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

      {tab === 'checkins' && checkinBoard}

      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {t.orgSettings}
              </h3>
              {!isAdmin && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {locale === 'mn' ? 'Зөвхөн админ засна' : 'Admin only'}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {locale === 'mn' ? 'Хүлцэх минут' : 'Grace minutes'}
                </label>
                <input
                  type="number"
                  disabled={!isAdmin}
                  value={settings.graceMinutes}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, graceMinutes: Number(e.target.value) || 0 })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {locale === 'mn' ? 'Илүү цаг итгэлцүүр' : 'Overtime multiplier'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  disabled={!isAdmin}
                  value={settings.overtimeMultiplier}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      overtimeMultiplier: Number(e.target.value) || 1.5,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num disabled:opacity-60"
                />
              </div>
            </div>
            <label className="flex items-center justify-between text-sm py-2">
              <span>{locale === 'mn' ? 'Ирц бүртгэхэд селфи шаардах' : 'Require selfie at clock-in'}</span>
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={settings.selfieRequired}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, selfieRequired: e.target.checked })
                }
                className="w-4 h-4 accent-blue-600 disabled:opacity-60"
              />
            </label>
            <label className="flex items-center justify-between text-sm py-2">
              <span>{locale === 'mn' ? 'Байршлын хатуу хяналт' : 'Strict geofence enforcement'}</span>
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={settings.geofenceStrict}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, geofenceStrict: e.target.checked })
                }
                className="w-4 h-4 accent-blue-600 disabled:opacity-60"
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
