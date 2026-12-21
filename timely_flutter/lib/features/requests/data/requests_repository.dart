import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../../auth/data/auth_repository.dart';
import '../domain/work_request.dart';

final requestsRepositoryProvider = Provider<RequestsRepository>(
  (ref) => RequestsRepository(ref.watch(supabaseClientProvider)),
);

final myRequestsProvider = FutureProvider<List<WorkRequest>>((ref) async {
  final profile = ref.watch(authProfileProvider).valueOrNull;
  if (profile == null) return [];
  return ref.watch(requestsRepositoryProvider).listMyRequests(profile.id);
});

class RequestsRepository {
  RequestsRepository(this._client);
  final SupabaseClient _client;

  Future<List<WorkRequest>> listMyRequests(String userId) async {
    final rows = await _client
        .from('requests')
        .select()
        .eq('user_id', userId)
        .order('created_at', ascending: false);
    return rows.map(WorkRequest.fromJson).toList();
  }

  Future<List<WorkRequest>> listOrgRequests(String orgId, {String? status}) async {
    var query = _client
        .from('requests')
        .select('*, profiles(full_name)')
        .eq('org_id', orgId);
    if (status != null && status != 'all') {
      query = query.eq('status', status);
    }
    final rows = await query.order('created_at', ascending: false);
    return rows.map(WorkRequest.fromJson).toList();
  }

  Future<void> submit({
    required String orgId,
    required String userId,
    required String type,
    required String startDate,
    required String endDate,
    required String reason,
    DateTime? correctedClockIn,
    DateTime? correctedClockOut,
  }) async {
    await _client.from('requests').insert({
      'org_id': orgId,
      'user_id': userId,
      'type': type,
      'status': 'pending',
      'start_date': startDate,
      'end_date': endDate,
      'reason': reason.trim(),
      'corrected_clock_in': correctedClockIn?.toUtc().toIso8601String(),
      'corrected_clock_out': correctedClockOut?.toUtc().toIso8601String(),
    });
  }

  Future<void> cancel(String requestId) async {
    await _client
        .from('requests')
        .update({'status': 'cancelled'})
        .eq('id', requestId);
  }

  Future<void> decide({
    required String requestId,
    required String approverId,
    required String status, // 'approved' | 'rejected'
    String? comment,
  }) async {
    await _client.from('requests').update({
      'status': status,
      'approver_id': approverId,
      'approver_comment': comment?.trim(),
      'decided_at': DateTime.now().toUtc().toIso8601String(),
    }).eq('id', requestId);
  }

  Future<void> bulkApprove({
    required List<String> requestIds,
    required String approverId,
  }) async {
    for (final id in requestIds) {
      await decide(requestId: id, approverId: approverId, status: 'approved');
    }
  }
}
