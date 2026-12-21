import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { ClockView, HistoryView } from './components/ClockAndHistory';
import { EmployeePayrollView, RequestsView } from './components/RequestsAndPayroll';
import {
  Announcement,
  AttendanceRecord,
  AuditEntry,
  COPY,
  Employee,
  INITIAL_ANNOUNCEMENTS,
  INITIAL_ATTENDANCE,
  INITIAL_AUDIT,
  INITIAL_EMPLOYEES,
  INITIAL_LOCATIONS,
  INITIAL_ORG_SETTINGS,
  INITIAL_REQUESTS,
  INITIAL_SHIFTS,
  Locale,
  OrgSettings,
  RequestType,
  UserRole,
  WorkRequest,
  downloadCsv,
  formatUbTime,
} from './data/timelyData';

type MainView = 'clock' | 'history' | 'requests' | 'payroll' | 'admin';

export default function App() {
  const [locale, setLocale] = useState<Locale>(() => {
    const saved = localStorage.getItem('bgc_time_locale');
    return saved === 'en' ? 'en' : 'mn';
  });
  const [dark, setDark] = useState<boolean>(() => localStorage.getItem('bgc_time_dark') === 'true');
  const [role, setRole] = useState<UserRole>('admin');
  const [view, setView] = useState<MainView>('admin');
  const [isOffline, setIsOffline] = useState(false);

  const [employees, setEmployees] = useState<Employee[]>(() => {
    try {
      const s = localStorage.getItem('bgc_time_employees');
      return s ? JSON.parse(s) : INITIAL_EMPLOYEES;
    } catch {
      return INITIAL_EMPLOYEES;
    }
  });
  const [records, setRecords] = useState<AttendanceRecord[]>(() => {
    try {
      const s = localStorage.getItem('bgc_time_records');
      return s ? JSON.parse(s) : INITIAL_ATTENDANCE;
    } catch {
      return INITIAL_ATTENDANCE;
    }
  });
  const [requests, setRequests] = useState<WorkRequest[]>(() => {
    try {
      const s = localStorage.getItem('bgc_time_requests');
      return s ? JSON.parse(s) : INITIAL_REQUESTS;
    } catch {
      return INITIAL_REQUESTS;
    }
  });
  const [announcements, setAnnouncements] = useState<Announcement[]>(INITIAL_ANNOUNCEMENTS);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>(INITIAL_AUDIT);
  const [settings, setSettings] = useState<OrgSettings>(INITIAL_ORG_SETTINGS);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('bgc_time_dark', String(dark));
  }, [dark]);

  useEffect(() => {
    localStorage.setItem('bgc_time_locale', locale);
  }, [locale]);

  useEffect(() => {
    localStorage.setItem('bgc_time_employees', JSON.stringify(employees));
  }, [employees]);

  useEffect(() => {
    localStorage.setItem('bgc_time_records', JSON.stringify(records));
  }, [records]);

  useEffect(() => {
    localStorage.setItem('bgc_time_requests', JSON.stringify(requests));
  }, [requests]);

  const t = COPY[locale];
  const currentEmployee = employees.find((e) => e.id === 'emp-2') ?? employees[0];
  const currentAdmin = employees.find((e) => e.role === 'admin') ?? employees[0];
  const activeShift = INITIAL_SHIFTS[0];

  const switchRole = (next: UserRole) => {
    setRole(next);
    setView(next === 'admin' ? 'admin' : 'clock');
  };

  const handleClockIn = (params: {
    lat: number;
    lng: number;
    insideGeofence: boolean;
    isRemote: boolean;
    isMockLocation: boolean;
    distanceMeters: number;
  }) => {
    if (settings.geofenceStrict && !params.insideGeofence && !currentEmployee.remoteAllowed) {
      return { ok: false, message: `${t.outsideBlocked} (${Math.round(params.distanceMeters)}m)` };
    }
    const nowUtc = new Date().toISOString();
    const rec: AttendanceRecord = {
      id: `att-${Date.now()}`,
      clientUuid: crypto.randomUUID(),
      userId: currentEmployee.id,
      workDate: '2026-12-21',
      clockInUtc: nowUtc,
      clockOutUtc: null,
      inLat: params.lat,
      inLng: params.lng,
      insideGeofence: params.insideGeofence,
      isRemote: params.isRemote,
      isMockLocation: params.isMockLocation,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      workedMinutes: 0,
      overtimeMinutes: 0,
      source: isOffline ? 'offline_sync' : 'mobile',
      pendingSync: isOffline,
    };
    setRecords((prev) => [rec, ...prev]);

    if (params.isMockLocation) return { ok: true, message: t.mockWarning };
    if (isOffline) return { ok: true, message: t.offlineSaved };
    if (params.isRemote) return { ok: true, message: t.remoteRecorded };
    return { ok: true, message: t.insideGeofence };
  };

  const handleClockOut = (recordId: string) => {
    const nowUtc = new Date().toISOString();
    setRecords((prev) =>
      prev.map((r) => {
        if (r.id !== recordId) return r;
        const mins = Math.max(
          1,
          Math.round((new Date(nowUtc).getTime() - new Date(r.clockInUtc).getTime()) / 60000),
        );
        return {
          ...r,
          clockOutUtc: nowUtc,
          workedMinutes: mins,
          pendingSync: isOffline ? true : r.pendingSync,
        };
      }),
    );
    return {
      ok: true,
      message: isOffline
        ? t.offlineSaved
        : locale === 'mn'
        ? 'Ажлын цаг амжилттай хаагдлаа.'
        : 'Clocked out successfully.',
    };
  };

  const handleSyncNow = () => {
    setRecords((prev) => prev.map((r) => ({ ...r, pendingSync: false })));
  };

  const handleToggleOffline = () => {
    setIsOffline((prev) => {
      const next = !prev;
      if (!next) {
        // Auto-sync when returning online
        setRecords((recs) => recs.map((r) => ({ ...r, pendingSync: false })));
      }
      return next;
    });
  };

  const handleSubmitRequest = (req: {
    type: RequestType;
    startDate: string;
    endDate: string;
    reason: string;
  }) => {
    setRequests((prev) => [
      {
        id: `req-${Date.now()}`,
        userId: currentEmployee.id,
        type: req.type,
        status: 'pending',
        startDate: req.startDate,
        endDate: req.endDate,
        reason: req.reason,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const handleDecideRequest = (
    id: string,
    status: 'approved' | 'rejected',
    comment: string,
  ) => {
    const target = requests.find((r) => r.id === id);
    setRequests((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status, approverComment: comment } : r)),
    );
    if (status === 'approved' && target) {
      if (target.type === 'forgot_clock') {
        const newRec: AttendanceRecord = {
          id: `att-corr-${Date.now()}`,
          clientUuid: crypto.randomUUID(),
          userId: target.userId,
          workDate: target.startDate,
          clockInUtc: `${target.startDate}T01:00:00Z`,
          clockOutUtc: `${target.startDate}T10:00:00Z`,
          inLat: 47.9185,
          inLng: 106.9176,
          insideGeofence: true,
          isRemote: false,
          isMockLocation: false,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          workedMinutes: 480,
          overtimeMinutes: 0,
          source: 'request_correction',
          notes: target.reason,
        };
        setRecords((prev) => [newRec, ...prev]);
      } else if (target.type === 'leave_annual') {
        setEmployees((prev) =>
          prev.map((e) =>
            e.id === target.userId
              ? { ...e, leaveBalance: Math.max(0, e.leaveBalance - 1) }
              : e,
          ),
        );
      }
      setAuditLogs((prev) => [
        {
          id: `aud-${Date.now()}`,
          actor: currentAdmin.fullName,
          entity: 'requests',
          action: status,
          detail: `${target.type} (${target.startDate}) → ${status}`,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ]);
    }
  };

  const handleBulkApprove = () => {
    requests
      .filter((r) => r.status === 'pending')
      .forEach((r) =>
        handleDecideRequest(r.id, 'approved', locale === 'mn' ? 'Бөөнөөр зөвшөөрсөн' : 'Bulk approved'),
      );
  };

  const handleQuickExportCsv = () => {
    downloadCsv('bgc_time_attendance.csv', [
      ['Date', 'Code', 'Employee', 'Department', 'Clock In', 'Clock Out', 'Worked Hours', 'Late Mins', 'Remote', 'Source'],
      ...records.map((r) => {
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
          r.isRemote ? 'Yes' : 'No',
          r.source,
        ];
      }),
    ]);
  };

  const navLinks: { id: MainView; label: string }[] = [
    { id: 'clock', label: t.navClock },
    { id: 'history', label: t.navHistory },
    { id: 'requests', label: t.navRequests },
    { id: 'payroll', label: t.navPayroll },
    { id: 'admin', label: t.navAdmin },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            onClick={() => setView('clock')}
            className="text-xl font-bold tracking-tight text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0"
          >
            {t.brand}
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navLinks.map((link) => (
              <button
                key={link.id}
                onClick={() => {
                  setView(link.id);
                  setRole(link.id === 'admin' ? 'admin' : 'employee');
                }}
                className={`whitespace-nowrap shrink-0 transition-colors border-b-2 py-5 -mb-[1px] ${
                  view === link.id
                    ? 'border-blue-600 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {link.label}
              </button>
            ))}
          </nav>

          <button
            onClick={handleQuickExportCsv}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {t.exportCsv}
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-24 md:pb-12">
        {/* Workspace Toolbar (Role, Language, Theme) */}
        <div className="flex flex-wrap items-center justify-between gap-4 no-print">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {settings.orgName}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {locale === 'mn'
                ? 'Цаг бүртгэл, байршлын хяналт, хүсэлт ба цалингийн тайлан'
                : 'Time attendance, geofence verification, requests, and payroll reporting'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
              <button
                onClick={() => switchRole('employee')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  role === 'employee'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.roleEmployee}
              </button>
              <button
                onClick={() => switchRole('admin')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  role === 'admin'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {t.roleAdmin}
              </button>
            </div>

            <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
              {(['mn', 'en'] as const).map((code) => (
                <button
                  key={code}
                  onClick={() => setLocale(code)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                    locale === code
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {code === 'mn' ? 'МН' : 'EN'}
                </button>
              ))}
            </div>

            <button
              onClick={() => setDark((d) => !d)}
              aria-label={dark ? t.light : t.dark}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Active View */}
        {view === 'clock' && (
          <ClockView
            locale={locale}
            employee={currentEmployee}
            shift={activeShift}
            locations={INITIAL_LOCATIONS}
            settings={settings}
            records={records}
            isOffline={isOffline}
            onToggleOffline={handleToggleOffline}
            onSyncNow={handleSyncNow}
            onClockIn={handleClockIn}
            onClockOut={handleClockOut}
          />
        )}

        {view === 'history' && (
          <HistoryView locale={locale} employee={currentEmployee} records={records} />
        )}

        {view === 'requests' && (
          <RequestsView
            locale={locale}
            employee={currentEmployee}
            requests={requests}
            announcements={announcements}
            onSubmitRequest={handleSubmitRequest}
            onCancelRequest={(id) =>
              setRequests((prev) =>
                prev.map((r) => (r.id === id ? { ...r, status: 'cancelled' } : r)),
              )
            }
          />
        )}

        {view === 'payroll' && (
          <EmployeePayrollView
            locale={locale}
            employee={currentEmployee}
            records={records}
            settings={settings}
          />
        )}

        {view === 'admin' && (
          <AdminDashboard
            locale={locale}
            employees={employees}
            records={records}
            requests={requests}
            locations={INITIAL_LOCATIONS}
            shifts={INITIAL_SHIFTS}
            announcements={announcements}
            auditLogs={auditLogs}
            settings={settings}
            onAddEmployee={(emp) =>
              setEmployees((prev) => [...prev, { ...emp, id: `emp-${Date.now()}` }])
            }
            onToggleRemote={(empId) =>
              setEmployees((prev) =>
                prev.map((e) =>
                  e.id === empId ? { ...e, remoteAllowed: !e.remoteAllowed } : e,
                ),
              )
            }
            onDecideRequest={handleDecideRequest}
            onBulkApprove={handleBulkApprove}
            onPostAnnouncement={(title, body) =>
              setAnnouncements((prev) => [
                {
                  id: `ann-${Date.now()}`,
                  title,
                  body,
                  department: null,
                  createdAt: new Date().toISOString(),
                },
                ...prev,
              ])
            }
            onUpdateSettings={setSettings}
            onManualAddRecord={(userId, workDate, note) => {
              const emp = employees.find((e) => e.id === userId);
              setRecords((prev) => [
                {
                  id: `att-man-${Date.now()}`,
                  clientUuid: crypto.randomUUID(),
                  userId,
                  workDate,
                  clockInUtc: `${workDate}T01:00:00Z`,
                  clockOutUtc: `${workDate}T10:00:00Z`,
                  inLat: 47.9185,
                  inLng: 106.9176,
                  insideGeofence: true,
                  isRemote: false,
                  isMockLocation: false,
                  lateMinutes: 0,
                  earlyLeaveMinutes: 0,
                  workedMinutes: 480,
                  overtimeMinutes: 0,
                  source: 'admin_manual',
                  notes: note,
                },
                ...prev,
              ]);
              setAuditLogs((prev) => [
                {
                  id: `aud-${Date.now()}`,
                  actor: currentAdmin.fullName,
                  entity: 'attendance_records',
                  action: 'insert',
                  detail: `${emp?.fullName ?? userId} (${workDate}): ${note}`,
                  timestamp: new Date().toISOString(),
                },
                ...prev,
              ]);
            }}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 h-16 no-print">
        {navLinks.map((link) => (
          <button
            key={link.id}
            onClick={() => {
              setView(link.id);
              setRole(link.id === 'admin' ? 'admin' : 'employee');
            }}
            className={`flex items-center justify-center text-[11px] font-semibold transition-colors ${
              view === link.id
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {link.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
