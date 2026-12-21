import 'dart:convert';
import 'dart:io';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:uuid/uuid.dart';
import '../../../core/services/offline_queue_service.dart';
import '../../../core/utils/attendance_calculator.dart';
import '../../../core/utils/geofence_utils.dart';
import '../../../core/utils/timezone_utils.dart';
import '../../auth/data/auth_repository.dart';
import '../domain/attendance_record.dart';

final offlineQueueStoreProvider = Provider<OfflineQueueStore>(
  (ref) => SqfliteOfflineQueueStore(),
);

final attendanceRepositoryProvider = Provider<AttendanceRepository>(
  (ref) => AttendanceRepository(
    client: ref.watch(supabaseClientProvider),
    queueStore: ref.watch(offlineQueueStoreProvider),
  ),
);

final pendingSyncCountProvider = FutureProvider<int>(
  (ref) => ref.watch(offlineQueueStoreProvider).pendingCount(),
);

final openAttendanceProvider = FutureProvider<AttendanceRecord?>((ref) async {
  final profile = ref.watch(authProfileProvider).valueOrNull;
  if (profile == null) return null;
  return ref.watch(attendanceRepositoryProvider).getOpenRecord(profile.id);
});

final monthlyHistoryProvider = FutureProvider<List<AttendanceRecord>>((ref) async {
  final profile = ref.watch(authProfileProvider).valueOrNull;
  if (profile == null) return [];
  final now = DateTime.now();
  return ref
      .watch(attendanceRepositoryProvider)
      .getMonthHistory(profile.id, now.year, now.month);
});

class AttendanceRepository {
  AttendanceRepository({
    required SupabaseClient client,
    required OfflineQueueStore queueStore,
  })  : _client = client,
        _queueStore = queueStore;

  final SupabaseClient _client;
  final OfflineQueueStore _queueStore;
  final _uuid = const Uuid();

  Future<bool> _hasNetwork() async {
    final result = await Connectivity().checkConnectivity();
    return result.any((c) => c != ConnectivityResult.none);
  }

  Future<AttendanceRecord?> getOpenRecord(String userId) async {
    final row = await _client
        .from('attendance_records')
        .select()
        .eq('user_id', userId)
        .isFilter('clock_out_at', null)
        .order('clock_in_at', ascending: false)
        .limit(1)
        .maybeSingle();
    return row == null ? null : AttendanceRecord.fromJson(row);
  }

  Future<List<AttendanceRecord>> getMonthHistory(
    String userId,
    int year,
    int month,
  ) async {
    final from = '$year-${month.toString().padLeft(2, '0')}-01';
    final nextMonth = month == 12 ? 1 : month + 1;
    final nextYear = month == 12 ? year + 1 : year;
    final to = '$nextYear-${nextMonth.toString().padLeft(2, '0')}-01';

    final rows = await _client
        .from('attendance_records')
        .select()
        .eq('user_id', userId)
        .gte('work_date', from)
        .lt('work_date', to)
        .order('work_date', ascending: false);

    return rows.map((r) => AttendanceRecord.fromJson(r)).toList();
  }

  Future<List<WorkLocationSpec>> getAllowedLocations(String orgId) async {
    final rows = await _client
        .from('work_locations')
        .select()
        .eq('org_id', orgId)
        .eq('is_active', true);
    return rows
        .map(
          (r) => WorkLocationSpec(
            id: r['id'] as String,
            name: r['name'] as String,
            latitude: (r['latitude'] as num).toDouble(),
            longitude: (r['longitude'] as num).toDouble(),
            radiusMeters: (r['radius_meters'] as num).toInt(),
          ),
        )
        .toList();
  }

  Future<String?> uploadSelfie({
    required String orgId,
    required String userId,
    required File file,
  }) async {
    final path = '$orgId/$userId/${DateTime.now().millisecondsSinceEpoch}.jpg';
    await _client.storage.from('attendance-selfies').upload(path, file);
    return path;
  }

  Future<bool> clockIn({
    required String orgId,
    required String userId,
    required ShiftRule shift,
    required double lat,
    required double lng,
    required bool insideGeofence,
    required bool isRemote,
    required bool isMockLocation,
    double? distanceMeters,
    String? workLocationId,
    String? selfieUrl,
  }) async {
    final nowUtc = DateTime.now().toUtc();
    final clientUuid = _uuid.v4();
    final metrics = AttendanceCalculator.calculate(
      clockInUtc: nowUtc,
      shift: shift,
    );

    final payload = {
      'org_id': orgId,
      'user_id': userId,
      'client_uuid': clientUuid,
      'work_location_id': workLocationId,
      'work_date': TimezoneUtils.formatDate(nowUtc),
      'clock_in_at': nowUtc.toIso8601String(),
      'in_lat': lat,
      'in_lng': lng,
      'in_distance_m': distanceMeters,
      'inside_geofence': insideGeofence,
      'is_remote': isRemote,
      'is_mock_location': isMockLocation,
      'selfie_url': selfieUrl,
      'late_minutes': metrics.lateMinutes,
      'source': 'mobile',
      'flags': isMockLocation ? ['mock_location'] : [],
    };

    if (!await _hasNetwork()) {
      payload['source'] = 'offline_sync';
      await _queueStore.upsert(
        QueuedAttendanceAction(
          clientUuid: clientUuid,
          actionType: 'clock_in',
          payloadJson: jsonEncode(payload),
          createdAtUtc: nowUtc.toIso8601String(),
        ),
      );
      return false; // Saved offline
    }

    await _client.from('attendance_records').insert(payload);
    return true;
  }

  Future<bool> clockOut({
    required AttendanceRecord openRecord,
    required ShiftRule shift,
    required double lat,
    required double lng,
    double? distanceMeters,
  }) async {
    final nowUtc = DateTime.now().toUtc();
    final metrics = AttendanceCalculator.calculate(
      clockInUtc: openRecord.clockInAt,
      clockOutUtc: nowUtc,
      shift: shift,
    );

    final payload = {
      'record_id': openRecord.id,
      'clock_out_at': nowUtc.toIso8601String(),
      'out_lat': lat,
      'out_lng': lng,
      'out_distance_m': distanceMeters,
      'early_leave_mins': metrics.earlyLeaveMinutes,
      'worked_minutes': metrics.workedMinutes,
      'overtime_minutes': metrics.overtimeMinutes,
    };

    if (!await _hasNetwork()) {
      await _queueStore.upsert(
        QueuedAttendanceAction(
          clientUuid: _uuid.v4(),
          actionType: 'clock_out',
          payloadJson: jsonEncode(payload),
          createdAtUtc: nowUtc.toIso8601String(),
        ),
      );
      return false;
    }

    await _client.from('attendance_records').update({
      'clock_out_at': payload['clock_out_at'],
      'out_lat': lat,
      'out_lng': lng,
      'out_distance_m': distanceMeters,
      'early_leave_mins': metrics.earlyLeaveMinutes,
      'worked_minutes': metrics.workedMinutes,
      'overtime_minutes': metrics.overtimeMinutes,
    }).eq('id', openRecord.id);
    return true;
  }

  Future<int> flushOfflineQueue() async {
    if (!await _hasNetwork()) return 0;
    final runner = OfflineSyncRunner(
      store: _queueStore,
      uploader: (action) async {
        final data = action.payload;
        if (action.actionType == 'clock_in') {
          await _client.from('attendance_records').insert(data);
        } else if (action.actionType == 'clock_out') {
          final id = data.remove('record_id') as String;
          await _client.from('attendance_records').update(data).eq('id', id);
        }
      },
    );
    return runner.flush();
  }
}
