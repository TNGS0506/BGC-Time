import 'package:flutter_test/flutter_test.dart';
import 'package:timely/core/utils/payroll_calculator.dart';

void main() {
  const policy = PayrollPolicy(
    standardMonthlyHours: 168,
    overtimeMultiplier: 1.5,
    lateDeductionPerMinute: 500,
    socialInsuranceRate: 0.115,
    incomeTaxRate: 0.10,
    personalTaxCreditMnt: 20000,
  );

  group('PayrollCalculator', () {
    test('computes standard monthly payroll with Mongolian NDSh and HHOAT', () {
      final res = PayrollCalculator.compute(
        input: const PayrollInput(
          baseSalary: 3360000, // exactly 20,000 MNT/hr
          workedHours: 168,
          overtimeHours: 0,
          lateMinutes: 0,
          allowances: 300000,
        ),
        policy: policy,
      );

      expect(res.hourlyRate, 20000);
      expect(res.hoursPay, 3360000);
      expect(res.grossPay, 3660000);
      expect(res.socialInsurance, 420900); // 11.5%
      // taxable = 3,239,100 -> 10% = 323,910 - 20,000 credit = 303,910
      expect(res.incomeTax, 303910);
      expect(res.netPay, 2935190);
    });

    test('applies overtime multiplier and late deductions correctly', () {
      final res = PayrollCalculator.compute(
        input: const PayrollInput(
          baseSalary: 3360000,
          workedHours: 178,
          overtimeHours: 10,
          lateMinutes: 20,
          allowances: 0,
        ),
        policy: policy,
      );

      // Overtime: 10 * 20,000 * 1.5 = 300,000
      // Late deduction: 20 * 500 = 10,000
      expect(res.overtimePay, 300000);
      expect(res.lateDeduction, 10000);
      expect(res.grossPay, 3650000);
    });
  });
}
