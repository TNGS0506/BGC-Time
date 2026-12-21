import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../../core/utils/payroll_calculator.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../attendance/data/attendance_repository.dart';
import '../../auth/data/auth_repository.dart';

class EmployeePayrollScreen extends ConsumerWidget {
  const EmployeePayrollScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final profile = ref.watch(authProfileProvider).valueOrNull;
    final history = ref.watch(monthlyHistoryProvider).valueOrNull ?? [];

    if (profile == null) {
      return Scaffold(
        appBar: AppBar(title: Text(l10n.navPayroll)),
        body: Center(child: Text(l10n.noData)),
      );
    }

    final workedHours =
        history.fold<int>(0, (s, r) => s + r.workedMinutes) / 60.0;
    final overtimeHours =
        history.fold<int>(0, (s, r) => s + r.overtimeMinutes) / 60.0;
    final lateMins = history.fold<int>(0, (s, r) => s + r.lateMinutes);

    final breakdown = PayrollCalculator.compute(
      input: PayrollInput(
        baseSalary: profile.baseSalary,
        workedHours: workedHours > 0 ? workedHours : 168.0,
        overtimeHours: overtimeHours,
        lateMinutes: lateMins,
        allowances: profile.allowances,
      ),
      policy: const PayrollPolicy(),
    );

    final fmt = NumberFormat('#,##0', 'en_US');

    return Scaffold(
      appBar: AppBar(title: Text(l10n.navPayroll)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(l10n.netPay, style: Theme.of(context).textTheme.bodyMedium),
                  const SizedBox(height: 6),
                  Text(
                    '₮${fmt.format(breakdown.netPay)}',
                    style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                          color: Theme.of(context).colorScheme.primary,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Column(
              children: [
                _Row(label: l10n.baseSalary, amount: '₮${fmt.format(breakdown.baseSalary)}'),
                _Row(label: l10n.hoursPay, amount: '₮${fmt.format(breakdown.hoursPay)}'),
                _Row(label: l10n.overtimePay, amount: '₮${fmt.format(breakdown.overtimePay)}'),
                _Row(label: l10n.allowances, amount: '₮${fmt.format(breakdown.allowances)}'),
                const Divider(height: 1),
                _Row(label: l10n.lateDeduction, amount: '-₮${fmt.format(breakdown.lateDeduction)}'),
                _Row(label: l10n.socialInsurance, amount: '-₮${fmt.format(breakdown.socialInsurance)}'),
                _Row(label: l10n.incomeTax, amount: '-₮${fmt.format(breakdown.incomeTax)}'),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.label, required this.amount});
  final String label;
  final String amount;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      dense: true,
      title: Text(label),
      trailing: Text(
        amount,
        style: const TextStyle(
          fontWeight: FontWeight.w600,
          fontFeatures: [FontFeature.tabularFigures()],
        ),
      ),
    );
  }
}
