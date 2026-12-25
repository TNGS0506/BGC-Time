export type Locale = 'mn' | 'en';
export type UserRole = 'employee' | 'admin';
export type RequestType =
  | 'leave_annual'
  | 'leave_sick'
  | 'leave_unpaid'
  | 'overtime'
  | 'business_trip'
  | 'forgot_clock';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export const DEPARTMENTS = [
  'Хамгаалагч',
  'Ахлах',
  'Оператор',
  'Хүний нөөц',
  'Санхүү',
  'Удирдлага',
] as const;

export interface WorkLocation {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}

export interface ShiftTemplate {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  graceMinutes: number;
  crossesMidnight: boolean;
}

export interface Employee {
  id: string;
  code: string;
  fullName: string;
  email: string;
  phone: string;
  position: string;
  department: string;
  role: 'employee' | 'manager' | 'finance' | 'hr' | 'admin';
  baseSalary: number;
  allowances: number;
  remoteAllowed: boolean;
  leaveBalance: number;
  active: boolean;
  /** null until an admin or manager assigns a shift. */
  shiftId: string | null;
  workLocationIds?: string[];
}

export interface AttendanceRecord {
  id: string;
  clientUuid: string;
  userId: string;
  workDate: string; // YYYY-MM-DD
  clockInUtc: string;
  clockOutUtc: string | null;
  inLat: number;
  inLng: number;
  insideGeofence: boolean;
  isRemote: boolean;
  isMockLocation: boolean;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  workedMinutes: number;
  overtimeMinutes: number;
  source: 'mobile' | 'offline_sync' | 'admin_manual' | 'request_correction';
  notes?: string;
  pendingSync?: boolean;
}

export interface WorkRequest {
  id: string;
  userId: string;
  type: RequestType;
  status: RequestStatus;
  startDate: string;
  endDate: string;
  reason: string;
  approverComment?: string;
  createdAt: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  department: string | null;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  actor: string;
  entity: string;
  action: string;
  detail: string;
  timestamp: string;
}

export interface OrgSettings {
  orgName: string;
  timezone: string;
  graceMinutes: number;
  overtimeMultiplier: number;
  selfieRequired: boolean;
  geofenceStrict: boolean;
  lateDeductPerMin: number;
  standardMonthlyHours: number;
  socialInsuranceRate: number;
  incomeTaxRate: number;
  personalTaxCredit: number;
}

export const INITIAL_LOCATIONS: WorkLocation[] = [
  {
    id: 'loc-hq',
    name: 'Төв оффис (Сентрал Тауэр)',
    address: 'СБД, 8-р хороо, Сүхбаатарын талбай 2',
    lat: 47.9185,
    lng: 106.9176,
    radiusMeters: 100,
  },
  {
    id: 'loc-khan',
    name: 'Хан-Уул салбар',
    address: 'ХУД, 15-р хороо, Махатма Ганди гудамж',
    lat: 47.9012,
    lng: 106.9125,
    radiusMeters: 100,
  },
];

export const INITIAL_SHIFTS: ShiftTemplate[] = [
  {
    id: 'shift-day',
    name: 'Үндсэн өдрийн ээлж',
    startTime: '09:00',
    endTime: '18:00',
    breakMinutes: 60,
    graceMinutes: 10,
    crossesMidnight: false,
  },
  {
    id: 'shift-night',
    name: 'Шөнийн ээлж',
    startTime: '22:00',
    endTime: '06:00',
    breakMinutes: 45,
    graceMinutes: 10,
    crossesMidnight: true,
  },
];

export const INITIAL_EMPLOYEES: Employee[] = [
  {
    id: 'emp-1',
    code: 'BGC-001',
    fullName: 'Энхтуяа Дорж',
    email: 'admin@bgcdefence.mn',
    phone: '+97699110001',
    position: 'Хүний нөөцийн захирал',
    department: 'Үйл ажиллагаа',
    role: 'admin',
    baseSalary: 4200000,
    allowances: 350000,
    remoteAllowed: true,
    leaveBalance: 14,
    active: true,
    shiftId: 'shift-day',
  },
  {
    id: 'emp-2',
    code: 'BGC-002',
    fullName: 'Батболд Ганбат',
    email: 'batbold@bgcdefence.mn',
    phone: '+97699110002',
    position: 'Ахлах инженер',
    department: 'Инженерчлэл',
    role: 'employee',
    baseSalary: 3800000,
    allowances: 300000,
    remoteAllowed: false,
    leaveBalance: 12,
    active: true,
    shiftId: 'shift-day',
  },
  {
    id: 'emp-3',
    code: 'BGC-003',
    fullName: 'Сарантуяа Болд',
    email: 'sarantuya@bgcdefence.mn',
    phone: '+97699110003',
    position: 'Нягтлан бодогч',
    department: 'Санхүү',
    role: 'employee',
    baseSalary: 3200000,
    allowances: 250000,
    remoteAllowed: true,
    leaveBalance: 15,
    active: true,
    shiftId: 'shift-day',
  },
  {
    id: 'emp-4',
    code: 'BGC-004',
    fullName: 'Тэмүүлэн Очир',
    email: 'temuulen@bgcdefence.mn',
    phone: '+97699110004',
    position: 'Үйл ажиллагааны мэргэжилтэн',
    department: 'Үйл ажиллагаа',
    role: 'employee',
    baseSalary: 2600000,
    allowances: 200000,
    remoteAllowed: false,
    leaveBalance: 11,
    active: true,
    shiftId: 'shift-day',
  },
];

export const INITIAL_ORG_SETTINGS: OrgSettings = {
  orgName: 'BGC Defence',
  timezone: 'Asia/Ulaanbaatar',
  graceMinutes: 10,
  overtimeMultiplier: 1.5,
  selfieRequired: false,
  geofenceStrict: true,
  lateDeductPerMin: 500,
  standardMonthlyHours: 168,
  socialInsuranceRate: 0.115,
  incomeTaxRate: 0.1,
  personalTaxCredit: 20000,
};

export const MONGOLIA_HOLIDAYS = [
  { date: '2026-12-29', mn: 'Үндэсний эрх чөлөө, тусгаар тогтнолын өдөр', en: 'Independence Day' },
  { date: '2026-11-26', mn: 'Бүгд Найрамдах Улс тунхагласны өдөр', en: 'Republic Day' },
  { date: '2026-07-11', mn: 'Үндэсний их баяр наадам', en: 'Naadam Festival' },
];

export const INITIAL_ATTENDANCE: AttendanceRecord[] = [
  {
    id: 'att-1',
    clientUuid: 'c-att-1',
    userId: 'emp-2',
    workDate: '2026-12-18',
    clockInUtc: '2026-12-18T00:56:00Z',
    clockOutUtc: '2026-12-18T10:12:00Z',
    inLat: 47.9186,
    inLng: 106.9175,
    insideGeofence: true,
    isRemote: false,
    isMockLocation: false,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    workedMinutes: 496,
    overtimeMinutes: 16,
    source: 'mobile',
  },
  {
    id: 'att-2',
    clientUuid: 'c-att-2',
    userId: 'emp-2',
    workDate: '2026-12-17',
    clockInUtc: '2026-12-17T01:22:00Z',
    clockOutUtc: '2026-12-17T10:05:00Z',
    inLat: 47.9184,
    inLng: 106.9179,
    insideGeofence: true,
    isRemote: false,
    isMockLocation: false,
    lateMinutes: 22,
    earlyLeaveMinutes: 0,
    workedMinutes: 463,
    overtimeMinutes: 0,
    source: 'mobile',
  },
  {
    id: 'att-3',
    clientUuid: 'c-att-3',
    userId: 'emp-2',
    workDate: '2026-12-16',
    clockInUtc: '2026-12-16T01:02:00Z',
    clockOutUtc: '2026-12-16T09:35:00Z',
    inLat: 47.9185,
    inLng: 106.9176,
    insideGeofence: true,
    isRemote: false,
    isMockLocation: false,
    lateMinutes: 0,
    earlyLeaveMinutes: 25,
    workedMinutes: 453,
    overtimeMinutes: 0,
    source: 'mobile',
  },
  {
    id: 'att-4',
    clientUuid: 'c-att-4',
    userId: 'emp-3',
    workDate: '2026-12-21',
    clockInUtc: '2026-12-21T00:58:00Z',
    clockOutUtc: null,
    inLat: 47.9014,
    inLng: 106.9128,
    insideGeofence: false,
    isRemote: true,
    isMockLocation: false,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    workedMinutes: 0,
    overtimeMinutes: 0,
    source: 'mobile',
    notes: 'Гэрээс ажиллаж байгаа',
  },
  {
    id: 'att-5',
    clientUuid: 'c-att-5',
    userId: 'emp-4',
    workDate: '2026-12-21',
    clockInUtc: '2026-12-21T01:18:00Z',
    clockOutUtc: null,
    inLat: 47.9188,
    inLng: 106.9172,
    insideGeofence: true,
    isRemote: false,
    isMockLocation: false,
    lateMinutes: 18,
    earlyLeaveMinutes: 0,
    workedMinutes: 0,
    overtimeMinutes: 0,
    source: 'mobile',
  },
];

export const INITIAL_REQUESTS: WorkRequest[] = [
  {
    id: 'req-1',
    userId: 'emp-2',
    type: 'overtime',
    status: 'approved',
    startDate: '2026-12-18',
    endDate: '2026-12-18',
    reason: 'Серверийн шинэчлэлтийн ажил дуусгасан',
    approverComment: 'Зөвшөөрсөн',
    createdAt: '2026-12-18T11:00:00Z',
  },
  {
    id: 'req-2',
    userId: 'emp-4',
    type: 'forgot_clock',
    status: 'pending',
    startDate: '2026-12-19',
    endDate: '2026-12-19',
    reason: 'Өглөөний уулзалт шууд эхэлсэн тул бүртгүүлж амжаагүй',
    createdAt: '2026-12-19T05:00:00Z',
  },
  {
    id: 'req-3',
    userId: 'emp-3',
    type: 'leave_annual',
    status: 'pending',
    startDate: '2026-12-28',
    endDate: '2026-12-30',
    reason: 'Жилийн эцсийн амралт',
    createdAt: '2026-12-20T03:00:00Z',
  },
];

export const INITIAL_ANNOUNCEMENTS: Announcement[] = [
  {
    id: 'ann-1',
    title: 'Цаг бүртгэлийн шинэ журам',
    body: 'Өглөөний 09:10-аас хойш ирсэн бүртгэлийг хоцролтоор тооцох тул ээлжийн цагаа барина уу.',
    department: null,
    createdAt: '2026-12-15T02:00:00Z',
  },
  {
    id: 'ann-2',
    title: 'Жилийн эцсийн амралтын хүсэлт',
    body: 'Ээлжийн амралт авах хүсэлтээ дор хаяж 7 хоногийн өмнө BGC Time апп-аар илгээнэ үү.',
    department: 'Инженерчлэл',
    createdAt: '2026-12-18T06:00:00Z',
  },
];

export const INITIAL_AUDIT: AuditEntry[] = [
  {
    id: 'aud-1',
    actor: 'Энхтуяа Дорж',
    entity: 'attendance_records',
    action: 'update',
    detail: 'Батболд Ганбат (2026-12-17): гаралтын цагийг 18:05 болгож баталгаажуулав',
    timestamp: '2026-12-18T02:14:00Z',
  },
];

// Haversine distance in meters
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function evaluateGeofence(lat: number, lng: number, locations: WorkLocation[]) {
  let nearest: WorkLocation | null = null;
  let minD = Infinity;
  for (const loc of locations) {
    const d = distanceMeters(lat, lng, loc.lat, loc.lng);
    if (d < minD) {
      minD = d;
      nearest = loc;
    }
    if (d <= loc.radiusMeters) {
      return { inside: true, distanceMeters: d, location: loc };
    }
  }
  return { inside: false, distanceMeters: minD, location: nearest };
}

export function computePayroll(
  baseSalary: number,
  workedHours: number,
  overtimeHours: number,
  lateMinutes: number,
  allowances: number,
  settings: OrgSettings,
) {
  const hourlyRate = baseSalary / Math.max(1, settings.standardMonthlyHours);
  const regularHours = Math.max(0, Math.min(settings.standardMonthlyHours, workedHours - overtimeHours));
  const hoursPay = Math.round(regularHours * hourlyRate);
  const overtimePay = Math.round(overtimeHours * hourlyRate * settings.overtimeMultiplier);
  const lateDeduction = Math.round(lateMinutes * settings.lateDeductPerMin);
  const grossPay = Math.max(0, hoursPay + overtimePay + allowances - lateDeduction);
  const socialInsurance = Math.round(grossPay * settings.socialInsuranceRate);
  const taxable = Math.max(0, grossPay - socialInsurance);
  const incomeTax = Math.max(0, Math.round(taxable * settings.incomeTaxRate - settings.personalTaxCredit));
  const netPay = Math.max(0, grossPay - socialInsurance - incomeTax);
  return { hourlyRate: Math.round(hourlyRate), hoursPay, overtimePay, lateDeduction, grossPay, socialInsurance, incomeTax, netPay };
}

export function formatMnt(amount: number): string {
  return `₮${Math.round(amount).toLocaleString('en-US')}`;
}

export function formatUbTime(isoUtc: string): string {
  const d = new Date(new Date(isoUtc).getTime() + 8 * 3600 * 1000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export function formatUbClock(nowMs: number): string {
  const d = new Date(nowMs + 8 * 3600 * 1000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}`;
}

export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const escaped = rows
    .map((r) =>
      r
        .map((cell) => {
          const s = String(cell ?? '');
          return s.includes(',') || s.includes('"') || s.includes('\n')
            ? `"${s.replace(/"/g, '""')}"`
            : s;
        })
        .join(','),
    )
    .join('\n');
  const blob = new Blob([`\uFEFF${escaped}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const COPY = {
  mn: {
    brand: 'BGC Time',
    navClock: 'Цаг',
    navPatrol: 'Эргүүл',
    navHistory: 'Түүх',
    navRequests: 'Хүсэлт',
    navPayroll: 'Цалин',
    navAdmin: 'Админ',
    navFlutter: 'Flutter код',
    roleEmployee: 'Ажилтан',
    roleAdmin: 'Админ / ХН',
    dark: 'Харанхуй',
    light: 'Гэгээлэг',
    clockIn: 'Ажил эхлэх',
    clockOut: 'Ажил дуусах',
    notIn: 'Бүртгүүлээгүй байна',
    workingSince: 'аас хойш ажиллаж байна',
    todayShift: 'Өнөөдрийн ээлж',
    breakMin: 'завсарлага',
    graceMin: 'хүлцэх',
    pendingSync: 'Синк хүлээж буй',
    offlineMode: 'Интернетгүй горим (Offline)',
    onlineMode: 'Онлайн',
    syncNow: 'Синк хийх',
    gpsScenario: 'Байршлын симуляци',
    gpsOffice: 'Оффист (Сентрал Тауэр)',
    gpsOutside: 'Бүсээс гадуур (1.8 км)',
    gpsMock: 'Хуурамч GPS',
    insideGeofence: 'Оффисын бүсэд байна',
    outsideBlocked: 'Зөвшөөрөгдсөн ажлын байршлын бүсээс гадуур байна.',
    remoteRecorded: 'Зайнаас ажилласан бүртгэл хадгалагдлаа.',
    mockWarning: 'Хуурамч GPS илэрлээ. Бүртгэлд тэмдэглэгдсэн.',
    offlineSaved: 'Интернетгүй тул төхөөрөмжид хадгаллаа. Холбогдмогц автоматаар синк хийнэ.',
    weeklySchedule: 'Долоо хоногийн хуваарь',
    monthlySummary: 'Сарын хураангуй',
    hoursWorked: 'Ажилласан цаг',
    scheduledHours: 'Хуваарьт цаг',
    lateMinutes: 'Хоцролт (мин)',
    overtimeHours: 'Илүү цаг',
    absentDays: 'Тасалсан өдөр',
    onTime: 'Хэвийн',
    late: 'Хоцорсон',
    earlyLeave: 'Эрт тарсан',
    leave: 'Чөлөөтэй',
    holiday: 'Баяр',
    remote: 'Зайнаас',
    submitRequest: 'Хүсэлт илгээх',
    requestType: 'Төрөл',
    reason: 'Шалтгаан',
    cancel: 'Цуцлах',
    approve: 'Зөвшөөрөх',
    reject: 'Татгалзах',
    bulkApprove: 'Бүгдийг зөвшөөрөх',
    baseSalary: 'Үндсэн цалин',
    hoursPay: 'Цагийн хөлс',
    overtimePay: 'Илүү цагийн нэмэгдэл',
    allowances: 'Нэмэгдэл',
    lateDeduction: 'Хоцролтын суутгал',
    ndsh: 'НДШ (11.5%)',
    hhoat: 'ХХОАТ (10%)',
    netPay: 'Гарт олгох цалин',
    workingNow: 'Ажиллаж байгаа',
    notInYet: 'Ирээгүй',
    onLeaveToday: 'Чөлөөтэй',
    liveMap: 'Өнөөдрийн бүртгэлийн газрын зураг',
    employees: 'Ажилчид',
    locationsAndShifts: 'Байршил ба ээлж',
    requestsInbox: 'Хүсэлтийн хайрцаг',
    reportsPayroll: 'Тайлан ба цалин',
    announcements: 'Зарлал',
    auditLog: 'Өөрчлөлтийн бүртгэл',
    orgSettings: 'Байгууллагын тохиргоо',
    exportCsv: 'CSV татах',
    printPdf: 'PDF хэвлэх',
    addEmployee: 'Ажилтан нэмэх',
    saveSettings: 'Тохиргоо хадгалах',
    postAnnouncement: 'Зарлал нийтлэх',
    manualEntry: 'Гараар бүртгэл нэмэх',
  },
  en: {
    brand: 'BGC Time',
    navClock: 'Clock',
    navPatrol: 'Patrol',
    navHistory: 'History',
    navRequests: 'Requests',
    navPayroll: 'Payroll',
    navAdmin: 'Admin',
    navFlutter: 'Flutter Project',
    roleEmployee: 'Employee',
    roleAdmin: 'Admin / HR',
    dark: 'Dark',
    light: 'Light',
    clockIn: 'Clock In',
    clockOut: 'Clock Out',
    notIn: 'Not clocked in',
    workingSince: 'Working since',
    todayShift: "Today's shift",
    breakMin: 'break',
    graceMin: 'grace',
    pendingSync: 'Pending sync',
    offlineMode: 'Offline mode',
    onlineMode: 'Online',
    syncNow: 'Sync now',
    gpsScenario: 'GPS test scenario',
    gpsOffice: 'At office (Central Tower)',
    gpsOutside: 'Outside fence (1.8 km)',
    gpsMock: 'Mock GPS app',
    insideGeofence: 'Inside office geofence',
    outsideBlocked: 'Outside allowed work location geofence.',
    remoteRecorded: 'Recorded as remote work.',
    mockWarning: 'Mock GPS detected. This record has been flagged.',
    offlineSaved: 'Saved locally offline. It will sync automatically once online.',
    weeklySchedule: 'Weekly Schedule',
    monthlySummary: 'Monthly Summary',
    hoursWorked: 'Hours worked',
    scheduledHours: 'Scheduled hours',
    lateMinutes: 'Late (mins)',
    overtimeHours: 'Overtime (hrs)',
    absentDays: 'Absent days',
    onTime: 'On time',
    late: 'Late',
    earlyLeave: 'Early leave',
    leave: 'Leave',
    holiday: 'Holiday',
    remote: 'Remote',
    submitRequest: 'Submit Request',
    requestType: 'Type',
    reason: 'Reason',
    cancel: 'Cancel',
    approve: 'Approve',
    reject: 'Reject',
    bulkApprove: 'Approve all pending',
    baseSalary: 'Base salary',
    hoursPay: 'Hours pay',
    overtimePay: 'Overtime pay',
    allowances: 'Allowances',
    lateDeduction: 'Late deduction',
    ndsh: 'Social insurance (11.5%)',
    hhoat: 'Income tax (10%)',
    netPay: 'Net pay',
    workingNow: 'Working now',
    notInYet: 'Not in yet',
    onLeaveToday: 'On leave',
    liveMap: "Today's Clock-In Map",
    employees: 'Employees',
    locationsAndShifts: 'Locations & Shifts',
    requestsInbox: 'Requests Inbox',
    reportsPayroll: 'Reports & Payroll',
    announcements: 'Announcements',
    auditLog: 'Audit Log',
    orgSettings: 'Organization Settings',
    exportCsv: 'Export CSV',
    printPdf: 'Print / PDF',
    addEmployee: 'Add Employee',
    saveSettings: 'Save Settings',
    postAnnouncement: 'Post Announcement',
    manualEntry: 'Add Manual Record',
  },
} as const;

export const REQUEST_TYPE_LABELS: Record<RequestType, Record<Locale, string>> = {
  leave_annual: { mn: 'Ээлжийн амралт', en: 'Annual leave' },
  leave_sick: { mn: 'Өвчний чөлөө', en: 'Sick leave' },
  leave_unpaid: { mn: 'Цалингүй чөлөө', en: 'Unpaid leave' },
  overtime: { mn: 'Илүү цаг', en: 'Overtime' },
  business_trip: { mn: 'Томилолт', en: 'Business trip' },
  forgot_clock: { mn: 'Цаг бүртгүүлэхээ мартсан', en: 'Forgot to clock' },
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, Record<Locale, string>> = {
  pending: { mn: 'Хүлээгдэж буй', en: 'Pending' },
  approved: { mn: 'Зөвшөөрсөн', en: 'Approved' },
  rejected: { mn: 'Татгалзсан', en: 'Rejected' },
  cancelled: { mn: 'Цуцалсан', en: 'Cancelled' },
};
