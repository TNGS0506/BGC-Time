/// Pure-Dart monthly payroll calculation engine using Mongolian rules
/// (NDSh social insurance 11.5%, HHOAT income tax 10%, personal tax credit).
class PayrollPolicy {
  const PayrollPolicy({
    this.standardMonthlyHours = 168.0,
    this.overtimeMultiplier = 1.5,
    this.lateDeductionPerMinute = 500.0,
    this.socialInsuranceRate = 0.115,
    this.incomeTaxRate = 0.10,
    this.personalTaxCreditMnt = 20000.0,
  });

  final double standardMonthlyHours;
  final double overtimeMultiplier;
  final double lateDeductionPerMinute;
  final double socialInsuranceRate;
  final double incomeTaxRate;
  final double personalTaxCreditMnt;
}

class PayrollInput {
  const PayrollInput({
    required this.baseSalary,
    required this.workedHours,
    required this.overtimeHours,
    required this.lateMinutes,
    required this.allowances,
    this.otherDeductions = 0.0,
    this.hourlyRateOverride,
  });

  final double baseSalary;
  final double workedHours;
  final double overtimeHours;
  final int lateMinutes;
  final double allowances;
  final double otherDeductions;
  final double? hourlyRateOverride;
}

class PayrollBreakdown {
  const PayrollBreakdown({
    required this.baseSalary,
    required this.hourlyRate,
    required this.hoursPay,
    required this.overtimePay,
    required this.allowances,
    required this.lateDeduction,
    required this.otherDeductions,
    required this.grossPay,
    required this.socialInsurance,
    required this.incomeTax,
    required this.netPay,
  });

  final double baseSalary;
  final double hourlyRate;
  final double hoursPay;
  final double overtimePay;
  final double allowances;
  final double lateDeduction;
  final double otherDeductions;
  final double grossPay;
  final double socialInsurance;
  final double incomeTax;
  final double netPay;
}

class PayrollCalculator {
  PayrollCalculator._();

  static double _round2(double value) => (value * 100).round() / 100.0;

  static PayrollBreakdown compute({
    required PayrollInput input,
    required PayrollPolicy policy,
  }) {
    final safeStdHours =
        policy.standardMonthlyHours <= 0 ? 168.0 : policy.standardMonthlyHours;
    final hourlyRate = input.hourlyRateOverride ?? (input.baseSalary / safeStdHours);

    // Regular hours capped at workedHours (minus overtime already split out)
    final regularHours = (input.workedHours - input.overtimeHours)
        .clamp(0.0, safeStdHours);
    final hoursPay = _round2(regularHours * hourlyRate);
    final overtimePay =
        _round2(input.overtimeHours * hourlyRate * policy.overtimeMultiplier);
    final lateDeduction = _round2(input.lateMinutes * policy.lateDeductionPerMinute);

    final grossRaw =
        hoursPay + overtimePay + input.allowances - lateDeduction - input.otherDeductions;
    final grossPay = grossRaw < 0 ? 0.0 : _round2(grossRaw);

    final socialInsurance = _round2(grossPay * policy.socialInsuranceRate);
    final taxableBase = (grossPay - socialInsurance).clamp(0.0, double.infinity);
    final rawTax = (taxableBase * policy.incomeTaxRate) - policy.personalTaxCreditMnt;
    final incomeTax = rawTax < 0 ? 0.0 : _round2(rawTax);

    final netRaw = grossPay - socialInsurance - incomeTax;
    final netPay = netRaw < 0 ? 0.0 : _round2(netRaw);

    return PayrollBreakdown(
      baseSalary: _round2(input.baseSalary),
      hourlyRate: _round2(hourlyRate),
      hoursPay: hoursPay,
      overtimePay: overtimePay,
      allowances: _round2(input.allowances),
      lateDeduction: lateDeduction,
      otherDeductions: _round2(input.otherDeductions),
      grossPay: grossPay,
      socialInsurance: socialInsurance,
      incomeTax: incomeTax,
      netPay: netPay,
    );
  }
}
