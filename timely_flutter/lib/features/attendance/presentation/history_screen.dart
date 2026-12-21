import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/utils/timezone_utils.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../data/attendance_repository.dart';

class HistoryScreen extends ConsumerWidget {
  const HistoryScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final historyAsync = ref.watch(monthlyHistoryProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.navHistory)),
      body: historyAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(l10n.errorGeneric),
              const SizedBox(height: 8),
              FilledButton(
                onPressed: () => ref.invalidate(monthlyHistoryProvider),
                child: Text(l10n.retry),
              ),
            ],
          ),
        ),
        data: (records) {
          if (records.isEmpty) {
            return Center(child: Text(l10n.noData));
          }
          final totalWorkedMins =
              records.fold<int>(0, (sum, r) => sum + r.workedMinutes);
          final totalLateMins =
              records.fold<int>(0, (sum, r) => sum + r.lateMinutes);
          final totalOvertimeMins =
              records.fold<int>(0, (sum, r) => sum + r.overtimeMinutes);

          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(monthlyHistoryProvider),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          l10n.monthlySummary,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 12),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            _StatItem(
                              label: l10n.hoursWorked,
                              value: (totalWorkedMins / 60).toStringAsFixed(1),
                            ),
                            _StatItem(
                              label: l10n.lateMinutes,
                              value: '$totalLateMins',
                            ),
                            _StatItem(
                              label: l10n.overtimeHours,
                              value: (totalOvertimeMins / 60).toStringAsFixed(1),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                ...records.map(
                  (r) => Card(
                    margin: const EdgeInsets.only(bottom: 8),
                    child: ListTile(
                      title: Text(
                        '${r.workDate} · ${TimezoneUtils.formatTime(r.clockInAt)}'
                        ' – ${r.clockOutAt != null ? TimezoneUtils.formatTime(r.clockOutAt!) : '...'}',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      subtitle: Text(
                        '${TimezoneUtils.formatMinutes(r.workedMinutes)} · '
                        '${r.lateMinutes > 0 ? '${l10n.statusLate} (+${r.lateMinutes}м)' : l10n.statusOnTime}'
                        '${r.isRemote ? ' · ${l10n.remoteTag}' : ''}',
                      ),
                      trailing: Text(
                        r.insideGeofence ? 'GPS ✓' : (r.isRemote ? l10n.remoteTag : '!'),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _StatItem extends StatelessWidget {
  const _StatItem({required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: Theme.of(context).textTheme.bodySmall),
        const SizedBox(height: 4),
        Text(
          value,
          style: Theme.of(context).textTheme.titleLarge?.copyWith(
                fontWeight: FontWeight.w700,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
        ),
      ],
    );
  }
}
