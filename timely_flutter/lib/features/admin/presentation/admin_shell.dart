import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:latlong2/latlong.dart';
import '../../../core/services/export_service.dart';
import '../../../core/utils/payroll_calculator.dart';
import '../../../core/utils/timezone_utils.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../auth/data/auth_repository.dart';
import '../../profile/presentation/settings_controller.dart';
import '../../requests/data/requests_repository.dart';
import '../data/admin_repository.dart';

class AdminShell extends ConsumerStatefulWidget {
  const AdminShell({super.key});

  @override
  ConsumerState<AdminShell> createState() => _AdminShellState();
}

class _AdminShellState extends ConsumerState<AdminShell> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final screens = [
      const _LiveDashboardTab(),
      const _EmployeesTab(),
      const _AdminRequestsTab(),
      const _ReportsAndPayrollTab(),
      const _AdminSettingsTab(),
    ];

    return Scaffold(
      body: screens[_tab],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.dashboard_outlined),
            selectedIcon: const Icon(Icons.dashboard),
            label: l10n.adminNavDashboard,
          ),
          NavigationDestination(
            icon: const Icon(Icons.people_outline),
            selectedIcon: const Icon(Icons.people),
            label: l10n.adminNavEmployees,
          ),
          NavigationDestination(
            icon: const Icon(Icons.inbox_outlined),
            selectedIcon: const Icon(Icons.inbox),
            label: l10n.adminNavRequests,
          ),
          NavigationDestination(
            icon: const Icon(Icons.bar_chart_outlined),
            selectedIcon: const Icon(Icons.bar_chart),
            label: l10n.adminNavReports,
          ),
          NavigationDestination(
            icon: const Icon(Icons.settings_outlined),
            selectedIcon: const Icon(Icons.settings),
            label: l10n.adminNavSettings,
          ),
        ],
      ),
    );
  }
}

class _LiveDashboardTab extends ConsumerWidget {
  const _LiveDashboardTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final employees = ref.watch(orgEmployeesProvider).valueOrNull ?? [];
    final todayLogs = ref.watch(orgTodayAttendanceProvider).valueOrNull ?? [];

    final workingCount = todayLogs.where((r) => r.isOpen).length;
    final lateCount = todayLogs.where((r) => r.lateMinutes > 0).length;
    final notInCount =
        (employees.length - todayLogs.length).clamp(0, employees.length);

    final markers = todayLogs
        .where((r) => r.inLat != null && r.inLng != null)
        .map(
          (r) => Marker(
            point: LatLng(r.inLat!, r.inLng!),
            width: 32,
            height: 32,
            child: Icon(
              Icons.location_on,
              color: r.insideGeofence
                  ? const Color(0xFF16A34A)
                  : const Color(0xFFD97706),
              size: 32,
            ),
          ),
        )
        .toList();

    return Scaffold(
      appBar: AppBar(title: Text(l10n.adminNavDashboard)),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(orgEmployeesProvider);
          ref.invalidate(orgTodayAttendanceProvider);
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              crossAxisSpacing: 12,
              mainAxisSpacing: 12,
              childAspectRatio: 1.9,
              children: [
                _KpiCard(title: l10n.workingNow, value: '$workingCount'),
                _KpiCard(title: l10n.notInYet, value: '$notInCount'),
                _KpiCard(title: l10n.lateToday, value: '$lateCount'),
                _KpiCard(title: l10n.onLeaveToday, value: '0'),
              ],
            ),
            const SizedBox(height: 16),
            Text(
              l10n.liveMapTitle,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 8),
            SizedBox(
              height: 220,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(16),
                child: FlutterMap(
                  options: const MapOptions(
                    initialCenter: LatLng(47.9185, 106.9176),
                    initialZoom: 13,
                  ),
                  children: [
                    TileLayer(
                      urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                      userAgentPackageName: 'mn.timely.app',
                    ),
                    MarkerLayer(markers: markers),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            ...todayLogs.map(
              (r) => Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  title: Text(
                    '${TimezoneUtils.formatTime(r.clockInAt)}'
                    '${r.clockOutAt != null ? ' – ${TimezoneUtils.formatTime(r.clockOutAt!)}' : ' (${l10n.workingNow})'}',
                  ),
                  subtitle: Text(
                    '${r.workDate} · ${r.lateMinutes > 0 ? '${l10n.statusLate} (+${r.lateMinutes}м)' : l10n.statusOnTime}'
                    '${r.isMockLocation ? ' · MOCK GPS' : ''}',
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _EmployeesTab extends ConsumerWidget {
  const _EmployeesTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final employeesAsync = ref.watch(orgEmployeesProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.adminNavEmployees)),
      body: employeesAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (_, __) => Center(child: Text(l10n.errorGeneric)),
        data: (list) => ListView.builder(
          padding: const EdgeInsets.all(16),
          itemCount: list.length,
          itemBuilder: (ctx, i) {
            final emp = list[i];
            return Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                title: Text(
                  emp.fullName,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                subtitle: Text(
                  '${emp.position ?? ''} · ${emp.role}'
                  '${emp.remoteAllowed ? ' · ${l10n.remoteTag}' : ''}',
                ),
                trailing: Text(emp.employeeCode ?? ''),
              ),
            );
          },
        ),
      ),
    );
  }
}

class _AdminRequestsTab extends ConsumerWidget {
  const _AdminRequestsTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final profile = ref.watch(authProfileProvider).valueOrNull;
    if (profile == null) return const SizedBox.shrink();

    return Scaffold(
      appBar: AppBar(title: Text(l10n.adminNavRequests)),
      body: FutureBuilder(
        future: ref.read(requestsRepositoryProvider).listOrgRequests(profile.orgId),
        builder: (ctx, snap) {
          if (!snap.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final reqs = snap.data!;
          if (reqs.isEmpty) return Center(child: Text(l10n.noData));
          return ListView.builder(
            padding: const EdgeInsets.all(16),
            itemCount: reqs.length,
            itemBuilder: (ctx, i) {
              final req = reqs[i];
              return Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  title: Text('${req.employeeName ?? ''} · ${req.type}'),
                  subtitle: Text('${req.startDate} → ${req.endDate}\n${req.reason}'),
                  isThreeLine: true,
                  trailing: req.status == 'pending'
                      ? Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            IconButton(
                              tooltip: l10n.approve,
                              icon: const Icon(Icons.check, color: Color(0xFF16A34A)),
                              onPressed: () async {
                                await ref.read(requestsRepositoryProvider).decide(
                                      requestId: req.id,
                                      approverId: profile.id,
                                      status: 'approved',
                                    );
                                ref.invalidate(orgTodayAttendanceProvider);
                              },
                            ),
                            IconButton(
                              tooltip: l10n.reject,
                              icon: const Icon(Icons.close, color: Color(0xFFDC2626)),
                              onPressed: () async {
                                await ref.read(requestsRepositoryProvider).decide(
                                      requestId: req.id,
                                      approverId: profile.id,
                                      status: 'rejected',
                                    );
                              },
                            ),
                          ],
                        )
                      : Text(req.status),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _ReportsAndPayrollTab extends ConsumerWidget {
  const _ReportsAndPayrollTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final employees = ref.watch(orgEmployeesProvider).valueOrNull ?? [];

    final payrollRows = employees.map((e) {
      final res = PayrollCalculator.compute(
        input: PayrollInput(
          baseSalary: e.baseSalary,
          workedHours: 168,
          overtimeHours: 0,
          lateMinutes: 0,
          allowances: e.allowances,
        ),
        policy: const PayrollPolicy(),
      );
      return [
        e.fullName,
        e.employeeCode ?? '',
        res.grossPay.toStringAsFixed(0),
        res.socialInsurance.toStringAsFixed(0),
        res.incomeTax.toStringAsFixed(0),
        res.netPay.toStringAsFixed(0),
      ];
    }).toList();

    return Scaffold(
      appBar: AppBar(title: Text(l10n.adminNavReports)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: () => ExportService.exportAndShareCsv(
                    filename: 'timely_payroll.csv',
                    rows: [
                      ['Name', 'Code', 'Gross MNT', 'NDSh MNT', 'HHOAT MNT', 'Net MNT'],
                      ...payrollRows,
                    ],
                  ),
                  icon: const Icon(Icons.table_chart_outlined),
                  label: Text(l10n.exportCsv),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => ExportService.exportAndSharePdfTable(
                    filename: 'timely_payroll.pdf',
                    title: 'Timely — Monthly Payroll Report',
                    subtitle: 'Currency: MNT · Timezone: Asia/Ulaanbaatar',
                    headers: const ['Name', 'Code', 'Gross', 'NDSh', 'HHOAT', 'Net'],
                    rows: payrollRows,
                  ),
                  icon: const Icon(Icons.picture_as_pdf_outlined),
                  label: Text(l10n.exportPdf),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          ...payrollRows.map(
            (r) => Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                title: Text(r[0]),
                subtitle: Text('Gross: ₮${r[2]} · NDSh: ₮${r[3]} · Tax: ₮${r[4]}'),
                trailing: Text(
                  '₮${r[5]}',
                  style: const TextStyle(
                    fontWeight: FontWeight.w700,
                    fontFeatures: [FontFeature.tabularFigures()],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _AdminSettingsTab extends ConsumerWidget {
  const _AdminSettingsTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final settings = ref.watch(appSettingsProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.orgSettings)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Column(
              children: [
                ListTile(
                  title: Text(l10n.language),
                  trailing: SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'mn', label: Text('МН')),
                      ButtonSegment(value: 'en', label: Text('EN')),
                    ],
                    selected: {settings.localeCode},
                    onSelectionChanged: (s) =>
                        ref.read(appSettingsProvider.notifier).setLocale(s.first),
                  ),
                ),
                const Divider(height: 1),
                SwitchListTile(
                  title: Text(l10n.darkMode),
                  value: settings.themeMode == ThemeMode.dark,
                  onChanged: (v) =>
                      ref.read(appSettingsProvider.notifier).setDarkMode(v),
                ),
                const Divider(height: 1),
                ListTile(
                  title: Text(l10n.timezoneSetting),
                  trailing: const Text('Asia/Ulaanbaatar'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          OutlinedButton.icon(
            onPressed: () => ref.read(authProfileProvider.notifier).signOut(),
            icon: const Icon(Icons.logout),
            label: Text(l10n.logout),
          ),
        ],
      ),
    );
  }
}

class _KpiCard extends StatelessWidget {
  const _KpiCard({required this.title, required this.value});
  final String title;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Text(title, style: Theme.of(context).textTheme.bodySmall),
            const SizedBox(height: 6),
            Text(
              value,
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
            ),
          ],
        ),
      ),
    );
  }
}
