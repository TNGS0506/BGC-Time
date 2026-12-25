import { useState } from 'react';
import { Bell, Send } from 'lucide-react';
import {
  Announcement,
  AttendanceRecord,
  COPY,
  Employee,
  Locale,
  OrgSettings,
  REQUEST_STATUS_LABELS,
  REQUEST_TYPE_LABELS,
  RequestType,
  WorkRequest,
  computePayroll,
  formatMnt,
} from '../data/timelyData';

interface RequestsViewProps {
  locale: Locale;
  employee: Employee;
  requests: WorkRequest[];
  announcements: Announcement[];
  onSubmitRequest: (req: {
    type: RequestType;
    startDate: string;
    endDate: string;
    reason: string;
  }) => void;
  onCancelRequest: (id: string) => void;
}

export function RequestsView({
  locale,
  employee,
  requests,
  announcements,
  onSubmitRequest,
  onCancelRequest,
}: RequestsViewProps) {
  const t = COPY[locale];
  const [type, setType] = useState<RequestType>('leave_annual');
  const [startDate, setStartDate] = useState('2026-12-24');
  const [endDate, setEndDate] = useState('2026-12-25');
  const [reason, setReason] = useState('');

  const myRequests = requests.filter((r) => r.userId === employee.id);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;
    onSubmitRequest({ type, startDate, endDate, reason: reason.trim() });
    setReason('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            {t.submitRequest}
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
            {locale === 'mn' ? 'Амралтын үлдэгдэл' : 'Leave balance'}: {employee.leaveBalance}d
          </span>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            {t.requestType}
          </label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as RequestType)}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {(Object.keys(REQUEST_TYPE_LABELS) as RequestType[]).map((key) => (
              <option key={key} value={key}>
                {REQUEST_TYPE_LABELS[key][locale]}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              {locale === 'mn' ? 'Эхлэх' : 'Start'}
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              {locale === 'mn' ? 'Дуусах' : 'End'}
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
            {t.reason}
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            required
            placeholder={locale === 'mn' ? 'Шалтгаанаа бичнэ үү...' : 'Enter your reason...'}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <button
          type="submit"
          className="w-full h-11 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <Send className="w-4 h-4" />
          {t.submitRequest}
        </button>
      </form>

      <div className="lg:col-span-7 space-y-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {t.navRequests} ({myRequests.length})
            </h3>
          </div>
          {myRequests.length === 0 ? (
            <div className="p-6 text-sm text-slate-500 dark:text-slate-400">
              {locale === 'mn' ? 'Хүсэлт байхгүй байна.' : 'No requests submitted yet.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {myRequests.map((req) => (
                <div key={req.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {REQUEST_TYPE_LABELS[req.type][locale]} ·{' '}
                      <span className="font-mono-num font-normal text-slate-500 dark:text-slate-400">
                        {req.startDate} → {req.endDate}
                      </span>
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                      {req.reason}
                    </p>
                    {req.approverComment && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {locale === 'mn' ? 'Хариу тайлбар' : 'Approver note'}: {req.approverComment}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-4 sm:block sm:text-right shrink-0 sm:space-y-1">
                    <div
                      className={`text-xs font-semibold ${
                        req.status === 'approved'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : req.status === 'rejected'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {REQUEST_STATUS_LABELS[req.status][locale]}
                    </div>
                    {req.status === 'pending' && (
                      <button
                        onClick={() => onCancelRequest(req.id)}
                        className="text-xs text-slate-500 hover:text-rose-600 underline"
                      >
                        {t.cancel}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <Bell className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {t.announcements}
            </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {announcements.map((a) => (
              <div key={a.id} className="px-6 py-4">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  {a.title}
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{a.body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

interface PayrollViewProps {
  locale: Locale;
  employee: Employee;
  records: AttendanceRecord[];
  settings: OrgSettings;
}

export function EmployeePayrollView({
  locale,
  employee,
  records,
  settings,
}: PayrollViewProps) {
  const t = COPY[locale];
  const myRecords = records.filter((r) => r.userId === employee.id);
  const lateMins = myRecords.reduce((s, r) => s + r.lateMinutes, 0);
  const overtimeHours = myRecords.reduce((s, r) => s + r.overtimeMinutes, 0) / 60;
  // Standard full month baseline plus recorded overtime for clear breakdown preview
  const workedHours = settings.standardMonthlyHours + overtimeHours;

  const p = computePayroll(
    employee.baseSalary,
    workedHours,
    overtimeHours,
    lateMins,
    employee.allowances,
    settings,
  );

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          2026-12 · {employee.fullName} · {employee.code}
        </div>
        <div className="text-sm text-slate-600 dark:text-slate-300 mt-3">{t.netPay}</div>
        <div className="font-mono-num text-4xl font-bold text-blue-600 dark:text-blue-400 mt-1">
          {formatMnt(p.netPay)}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
        {[
          { label: t.baseSalary, val: formatMnt(employee.baseSalary) },
          { label: `${t.hoursPay} (${settings.standardMonthlyHours}h)`, val: formatMnt(p.hoursPay) },
          { label: `${t.overtimePay} (${overtimeHours.toFixed(1)}h × ${settings.overtimeMultiplier})`, val: formatMnt(p.overtimePay) },
          { label: t.allowances, val: formatMnt(employee.allowances) },
          { label: `${t.lateDeduction} (${lateMins}m)`, val: `-${formatMnt(p.lateDeduction)}` },
          { label: t.ndsh, val: `-${formatMnt(p.socialInsurance)}` },
          { label: t.hhoat, val: `-${formatMnt(p.incomeTax)}` },
        ].map((row) => (
          <div key={row.label} className="px-6 py-3.5 flex items-center justify-between gap-4 text-sm">
            <span className="text-slate-600 dark:text-slate-300">{row.label}</span>
            <span className="font-mono-num font-semibold text-slate-900 dark:text-white whitespace-nowrap shrink-0">
              {row.val}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
