import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../auth/data/auth_repository.dart';
import '../data/requests_repository.dart';

class RequestsScreen extends ConsumerWidget {
  const RequestsScreen({super.key});

  Future<void> _openCreateSheet(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context)!;
    final profile = ref.read(authProfileProvider).valueOrNull;
    if (profile == null) return;

    var selectedType = 'leave_annual';
    final reasonCtrl = TextEditingController();
    var startDate = DateTime.now();
    var endDate = DateTime.now();

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => Padding(
          padding: EdgeInsets.only(
            left: 20,
            right: 20,
            top: 20,
            bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                l10n.submitRequest,
                style: Theme.of(ctx).textTheme.titleLarge,
              ),
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                value: selectedType,
                decoration: InputDecoration(labelText: l10n.requestTypeLabel),
                items: [
                  DropdownMenuItem(value: 'leave_annual', child: Text(l10n.reqLeaveAnnual)),
                  DropdownMenuItem(value: 'leave_sick', child: Text(l10n.reqLeaveSick)),
                  DropdownMenuItem(value: 'leave_unpaid', child: Text(l10n.reqLeaveUnpaid)),
                  DropdownMenuItem(value: 'overtime', child: Text(l10n.reqOvertime)),
                  DropdownMenuItem(value: 'business_trip', child: Text(l10n.reqBusinessTrip)),
                  DropdownMenuItem(value: 'forgot_clock', child: Text(l10n.reqForgotClock)),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => selectedType = v);
                },
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: () async {
                  final picked = await showDateRangePicker(
                    context: ctx,
                    firstDate: DateTime(2024),
                    lastDate: DateTime(2030),
                    initialDateRange: DateTimeRange(start: startDate, end: endDate),
                  );
                  if (picked != null) {
                    setState(() {
                      startDate = picked.start;
                      endDate = picked.end;
                    });
                  }
                },
                icon: const Icon(Icons.date_range),
                label: Text(
                  '${DateFormat('yyyy-MM-dd').format(startDate)} → ${DateFormat('yyyy-MM-dd').format(endDate)}',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: reasonCtrl,
                maxLines: 3,
                decoration: InputDecoration(labelText: l10n.reasonLabel),
              ),
              const SizedBox(height: 16),
              FilledButton(
                onPressed: () async {
                  if (reasonCtrl.text.trim().isEmpty) return;
                  await ref.read(requestsRepositoryProvider).submit(
                        orgId: profile.orgId,
                        userId: profile.id,
                        type: selectedType,
                        startDate: DateFormat('yyyy-MM-dd').format(startDate),
                        endDate: DateFormat('yyyy-MM-dd').format(endDate),
                        reason: reasonCtrl.text,
                      );
                  ref.invalidate(myRequestsProvider);
                  if (ctx.mounted) Navigator.pop(ctx);
                },
                child: Text(l10n.submitRequest),
              ),
            ],
          ),
        ),
      ),
    );
    reasonCtrl.dispose();
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final requestsAsync = ref.watch(myRequestsProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.navRequests)),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _openCreateSheet(context, ref),
        icon: const Icon(Icons.add),
        label: Text(l10n.submitRequest),
      ),
      body: requestsAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(child: Text(l10n.errorGeneric)),
        data: (items) {
          if (items.isEmpty) {
            return Center(child: Text(l10n.noData));
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(myRequestsProvider),
            child: ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: items.length,
              itemBuilder: (ctx, i) {
                final req = items[i];
                return Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    title: Text('${req.type} · ${req.startDate} → ${req.endDate}'),
                    subtitle: Text(
                      req.approverComment != null
                          ? '${req.reason}\n${l10n.approverComment}: ${req.approverComment}'
                          : req.reason,
                    ),
                    trailing: req.status == 'pending'
                        ? TextButton(
                            onPressed: () async {
                              await ref.read(requestsRepositoryProvider).cancel(req.id);
                              ref.invalidate(myRequestsProvider);
                            },
                            child: Text(l10n.cancel),
                          )
                        : Text(req.status),
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }
}
