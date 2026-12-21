import ExcelJS from 'exceljs';
import {
  AttendanceRecord,
  Employee,
  OrgSettings,
  WorkLocation,
  computePayroll,
  formatUbTime,
} from '../data/timelyData';

export interface SalaryImportRow {
  empId: string;
  code: string;
  fullName: string;
  oldBaseSalary: number;
  newBaseSalary: number;
  oldAllowances: number;
  newAllowances: number;
  changed: boolean;
}

export interface SalaryImportPreview {
  matched: SalaryImportRow[];
  skipped: { rowNumber: number; label: string; reason: string }[];
}

const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB

function cellText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('').trim();
    }
  }
  return '';
}

function parseMoneyCell(val: ExcelJS.CellValue, fallback: number): number | null {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'object' && 'result' in val && typeof val.result === 'number') {
    return Number.isFinite(val.result) ? val.result : null;
  }
  const cleaned = cellText(val).replace(/[₮,\s_]/g, '');
  if (!cleaned) return fallback;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function formatLocationNames(emp: Employee, locations: WorkLocation[]): string {
  const ids = emp.workLocationIds;
  if (!ids || ids.length === 0) return 'All locations';
  const matched = locations.filter((l) => ids.includes(l.id)).map((l) => l.name);
  return matched.length > 0 ? matched.join(', ') : 'All locations';
}

export async function exportPayrollWorkbook(params: {
  employees: Employee[];
  records: AttendanceRecord[];
  locations: WorkLocation[];
  settings: OrgSettings;
}): Promise<void> {
  const { employees, records, locations, settings } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'BGC Time';
  wb.created = new Date();

  const payrollSheet = wb.addWorksheet('Payroll', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  payrollSheet.columns = [
    { header: 'UID', key: 'uid', width: 28 },
    { header: 'Code', key: 'code', width: 12 },
    { header: 'Full Name', key: 'fullName', width: 24 },
    { header: 'Role', key: 'role', width: 12 },
    { header: 'Phone', key: 'phone', width: 16 },
    { header: 'Department', key: 'department', width: 18 },
    { header: 'Position', key: 'position', width: 20 },
    { header: 'Work Locations', key: 'locations', width: 26 },
    { header: 'Status', key: 'status', width: 11 },
    { header: 'Remote Allowed', key: 'remote', width: 15 },
    { header: 'Leave Balance (days)', key: 'leave', width: 18 },
    { header: 'Base Salary (MNT)', key: 'baseSalary', width: 19 },
    { header: 'Allowances (MNT)', key: 'allowances', width: 18 },
    { header: 'Worked Hours', key: 'workedHours', width: 14 },
    { header: 'Overtime Hours', key: 'overtimeHours', width: 15 },
    { header: 'Late Minutes', key: 'lateMinutes', width: 13 },
    { header: 'Gross Pay (MNT)', key: 'grossPay', width: 18 },
    { header: 'NDSh (MNT)', key: 'ndsh', width: 16 },
    { header: 'HHOAT (MNT)', key: 'hhoat', width: 16 },
    { header: 'Net Pay (MNT)', key: 'netPay', width: 18 },
  ];

  // Header styling
  const headerRow = payrollSheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  headerRow.height = 28;
  headerRow.eachCell((cell, colNumber) => {
    const isEditable = colNumber === 12 || colNumber === 13;
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isEditable ? 'FF0F766E' : 'FF1D4ED8' },
    };
  });

  employees.forEach((emp) => {
    const empRecs = records.filter((r) => r.userId === emp.id);
    const workedHours = empRecs.reduce((s, r) => s + r.workedMinutes, 0) / 60;
    const overtimeHours = empRecs.reduce((s, r) => s + r.overtimeMinutes, 0) / 60;
    const lateMinutes = empRecs.reduce((s, r) => s + r.lateMinutes, 0);
    const p = computePayroll(
      emp.baseSalary,
      settings.standardMonthlyHours + overtimeHours,
      overtimeHours,
      lateMinutes,
      emp.allowances,
      settings,
    );

    const row = payrollSheet.addRow({
      uid: emp.id,
      code: emp.code,
      fullName: emp.fullName,
      role: emp.role,
      phone: emp.phone || '',
      department: emp.department,
      position: emp.position,
      locations: formatLocationNames(emp, locations),
      status: emp.active ? 'Active' : 'Inactive',
      remote: emp.remoteAllowed ? 'Yes' : 'No',
      leave: emp.leaveBalance,
      baseSalary: Math.round(emp.baseSalary),
      allowances: Math.round(emp.allowances),
      workedHours: Number(workedHours.toFixed(2)),
      overtimeHours: Number(overtimeHours.toFixed(2)),
      lateMinutes: Math.round(lateMinutes),
      grossPay: Math.round(p.grossPay),
      ndsh: Math.round(p.socialInsurance),
      hhoat: Math.round(p.incomeTax),
      netPay: Math.round(p.netPay),
    });

    // Subtle highlight on editable salary columns for accountants
    row.getCell('baseSalary').fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF0FDFA' },
    };
    row.getCell('allowances').fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF0FDFA' },
    };
  });

  if (employees.length > 0) {
    const lastDataRow = employees.length + 1;
    const totalRow = payrollSheet.addRow({
      fullName: 'TOTAL',
      baseSalary: { formula: `SUM(L2:L${lastDataRow})` },
      allowances: { formula: `SUM(M2:M${lastDataRow})` },
      workedHours: { formula: `SUM(N2:N${lastDataRow})` },
      overtimeHours: { formula: `SUM(O2:O${lastDataRow})` },
      lateMinutes: { formula: `SUM(P2:P${lastDataRow})` },
      grossPay: { formula: `SUM(Q2:Q${lastDataRow})` },
      ndsh: { formula: `SUM(R2:R${lastDataRow})` },
      hhoat: { formula: `SUM(S2:S${lastDataRow})` },
      netPay: { formula: `SUM(T2:T${lastDataRow})` },
    });
    totalRow.font = { bold: true };
    totalRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
    });
  }

  ['baseSalary', 'allowances', 'grossPay', 'ndsh', 'hhoat', 'netPay'].forEach((key) => {
    payrollSheet.getColumn(key).numFmt = '#,##0';
  });
  ['workedHours', 'overtimeHours'].forEach((key) => {
    payrollSheet.getColumn(key).numFmt = '0.00';
  });

  // Sheet 2: Attendance detail
  const attSheet = wb.addWorksheet('Attendance', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  attSheet.columns = [
    { header: 'Date', key: 'date', width: 13 },
    { header: 'Code', key: 'code', width: 12 },
    { header: 'Employee', key: 'employee', width: 24 },
    { header: 'Department', key: 'department', width: 18 },
    { header: 'Clock In (UB)', key: 'clockIn', width: 14 },
    { header: 'Clock Out (UB)', key: 'clockOut', width: 14 },
    { header: 'Worked Hours', key: 'workedHours', width: 14 },
    { header: 'Late Mins', key: 'lateMins', width: 11 },
    { header: 'Overtime Mins', key: 'overtimeMins', width: 14 },
    { header: 'Inside Geofence', key: 'inside', width: 16 },
    { header: 'Remote', key: 'remote', width: 10 },
    { header: 'Source', key: 'source', width: 18 },
    { header: 'Notes', key: 'notes', width: 28 },
  ];
  const attHeader = attSheet.getRow(1);
  attHeader.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  attHeader.height = 24;
  attHeader.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF334155' },
    };
  });

  records.forEach((r) => {
    const emp = employees.find((e) => e.id === r.userId);
    attSheet.addRow({
      date: r.workDate,
      code: emp?.code ?? '',
      employee: emp?.fullName ?? r.userId,
      department: emp?.department ?? '',
      clockIn: formatUbTime(r.clockInUtc),
      clockOut: r.clockOutUtc ? formatUbTime(r.clockOutUtc) : 'Open',
      workedHours: Number((r.workedMinutes / 60).toFixed(2)),
      lateMins: Math.round(r.lateMinutes),
      overtimeMins: Math.round(r.overtimeMinutes),
      inside: r.insideGeofence ? 'Yes' : 'No',
      remote: r.isRemote ? 'Yes' : 'No',
      source: r.source,
      notes: r.notes ?? '',
    });
  });

  // Note sheet for accountants
  const helpSheet = wb.addWorksheet('Import Guide');
  helpSheet.getColumn(1).width = 90;
  helpSheet.addRow(['BGC Time — Accountant Excel Export & Import Guide']).font = { bold: true, size: 13 };
  helpSheet.addRow(['1. Edit only "Base Salary (MNT)" and "Allowances (MNT)" columns on the "Payroll" sheet (highlighted in teal).']);
  helpSheet.addRow(['2. Keep the "UID" or "Code" column unchanged so BGC Time matches each row to the right employee.']);
  helpSheet.addRow(['3. Save as .xlsx and upload using "Import Excel" inside Admin -> Reports & Payroll.']);
  helpSheet.addRow(['4. You will see a preview of every salary change before anything is saved to the database.']);

  const buffer = await wb.xlsx.writeBuffer();
  const dateStamp = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `BGC_Time_Payroll_${dateStamp}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function parsePayrollWorkbook(
  file: File,
  employees: Employee[],
): Promise<SalaryImportPreview> {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    throw new Error('Please upload an .xlsx Excel file.');
  }
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error('Excel file must be 5 MB or smaller.');
  }

  const buffer = await file.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const sheet = wb.getWorksheet('Payroll') ?? wb.worksheets[0];
  if (!sheet) {
    throw new Error('No worksheet found in the Excel file.');
  }

  const headerMap = new Map<string, number>();
  const headerRow = sheet.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    const key = cellText(cell.value).toLowerCase();
    if (key) headerMap.set(key, colNumber);
  });

  const findCol = (candidates: string[]): number | undefined => {
    for (const c of candidates) {
      for (const [header, col] of headerMap.entries()) {
        if (header === c || header.startsWith(c)) return col;
      }
    }
    return undefined;
  };

  const uidCol = findCol(['uid', 'user id', 'id']);
  const codeCol = findCol(['code', 'employee code']);
  const nameCol = findCol(['full name', 'employee', 'name']);
  const baseSalaryCol = findCol(['base salary', 'үндсэн цалин']);
  const allowancesCol = findCol(['allowances', 'allowance', 'нэмэгдэл']);

  if (!baseSalaryCol && !allowancesCol) {
    throw new Error(
      'Missing "Base Salary (MNT)" or "Allowances (MNT)" columns. Export the Excel template first and edit those columns.',
    );
  }
  if (!uidCol && !codeCol) {
    throw new Error('Missing "UID" or "Code" column to match employees.');
  }

  const byId = new Map(employees.map((e) => [e.id.toLowerCase(), e]));
  const byCode = new Map(employees.map((e) => [e.code.trim().toLowerCase(), e]));

  const matched: SalaryImportRow[] = [];
  const skipped: { rowNumber: number; label: string; reason: string }[] = [];
  const seenIds = new Set<string>();

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const rawUid = uidCol ? cellText(row.getCell(uidCol).value) : '';
    const rawCode = codeCol ? cellText(row.getCell(codeCol).value) : '';
    const rawName = nameCol ? cellText(row.getCell(nameCol).value) : '';

    // Skip empty rows or TOTAL summary row
    if (!rawUid && !rawCode) {
      if (rawName && rawName.toUpperCase() !== 'TOTAL') {
        skipped.push({ rowNumber, label: rawName, reason: 'Missing UID/Code' });
      }
      return;
    }

    const emp =
      (rawUid ? byId.get(rawUid.toLowerCase()) : undefined) ??
      (rawCode ? byCode.get(rawCode.toLowerCase()) : undefined);

    if (!emp) {
      skipped.push({
        rowNumber,
        label: rawName || rawCode || rawUid,
        reason: 'Employee not found',
      });
      return;
    }
    if (seenIds.has(emp.id)) {
      skipped.push({
        rowNumber,
        label: emp.fullName,
        reason: 'Duplicate row',
      });
      return;
    }
    seenIds.add(emp.id);

    const parsedBase = baseSalaryCol
      ? parseMoneyCell(row.getCell(baseSalaryCol).value, emp.baseSalary)
      : emp.baseSalary;
    const parsedAllow = allowancesCol
      ? parseMoneyCell(row.getCell(allowancesCol).value, emp.allowances)
      : emp.allowances;

    if (parsedBase === null || parsedBase < 0 || parsedBase > 100000000) {
      skipped.push({
        rowNumber,
        label: emp.fullName,
        reason: 'Invalid Base Salary (0 - 100,000,000)',
      });
      return;
    }
    if (parsedAllow === null || parsedAllow < 0 || parsedAllow > 50000000) {
      skipped.push({
        rowNumber,
        label: emp.fullName,
        reason: 'Invalid Allowances (0 - 50,000,000)',
      });
      return;
    }

    const newBaseSalary = Math.round(parsedBase);
    const newAllowances = Math.round(parsedAllow);
    matched.push({
      empId: emp.id,
      code: emp.code,
      fullName: emp.fullName,
      oldBaseSalary: Math.round(emp.baseSalary),
      newBaseSalary,
      oldAllowances: Math.round(emp.allowances),
      newAllowances,
      changed:
        newBaseSalary !== Math.round(emp.baseSalary) ||
        newAllowances !== Math.round(emp.allowances),
    });
  });

  return { matched, skipped };
}
