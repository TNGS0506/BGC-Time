import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../../auth/data/auth_repository.dart';
import '../../auth/domain/user_profile.dart';
import '../../attendance/domain/attendance_record.dart';

final adminRepositoryProvider = Provider<AdminRepository>(
  (ref) => AdminRepository(ref.watch(supabaseClientProvider)),
);

final orgEmployeesProvider = FutureProvider<List<UserProfile>>((ref) async {
  final profile = ref.watch(authProfileProvider).valueOrNull;
  if (profile == null) return [];
  return ref.watch(adminRepositoryProvider).listEmployees(profile.orgId);
});

final orgTodayAttendanceProvider =
    FutureProvider<List<AttendanceRecord>>((ref) async {
  final profile = ref.watch(authProfileProvider).valueOrNull;
  if (profile == null) return [];
  return ref.watch(adminRepositoryProvider).listTodayAttendance(profile.orgId);
});

class AdminRepository {
  AdminRepository(this._client);
  final SupabaseClient _client;

  Future<List<UserProfile>> listEmployees(String orgId) async {
    final rows = await _client
        .from('profiles')
        .select()
        .eq('org_id', orgId)
        .order('full_name');
    return rows.map(UserProfile.fromJson).toList();
  }

  Future<List<AttendanceRecord>> listTodayAttendance(String orgId) async {
    final today = DateTime.now().toUtc().add(const Duration(hours: 8));
    final dateStr =
        '${today.year}-${today.month.toString().padLeft(2, '0')}-${today.day.toString().padLeft(2, '0')}';
    final rows = await _client
        .from('attendance_records')
        .select()
        .eq('org_id', orgId)
        .eq('work_date', dateStr)
        .order('clock_in_at', ascending: false);
    return rows.map(AttendanceRecord.fromJson).toList();
  }

  Future<void> updateOrgSettings({
    required String orgId,
    required bool selfieRequired,
    required bool geofenceStrict,
    required int graceMinutes,
    required double overtimeMultiplier,
    required String timezone,
  }) async {
    await _client.from('organizations').update({
      'selfie_required': selfieRequired,
      'geofence_strict': geofenceStrict,
      'default_grace_mins': graceMinutes,
      'overtime_multiplier': overtimeMultiplier,
      'timezone': timezone,
      'updated_at': DateTime.now().toUtc().toIso8601String(),
    }).eq('id', orgId);
  }

  Future<void> postAnnouncement({
    required String orgId,
    required String authorId,
    required String title,
    required String body,
    String? departmentId,
  }) async {
    await _client.from('announcements').insert({
      'org_id': orgId,
      'author_id': authorId,
      'department_id': departmentId,
      'title': title.trim(),
      'body': body.trim(),
    });
  }

  Future<void> createWorkLocation({
    required String orgId,
    required String name,
    required String address,
    required double latitude,
    required double longitude,
    required int radiusMeters,
  }) async {
    await _client.from('work_locations').insert({
      'org_id': orgId,
      'name': name.trim(),
      'address': address.trim(),
      'latitude': latitude,
      'longitude': longitude,
      'radius_meters': radiusMeters,
    });
  }

  Future<void> createShift({
    required String orgId,
    required String name,
    required String startTime,
    required String endTime,
    required int breakMinutes,
    required int graceMinutes,
    required bool crossesMidnight,
  }) async {
    await _client.from('shifts').insert({
      'org_id': orgId,
      'name': name.trim(),
      'start_time': startTime,
      'end_time': endTime,
      'break_minutes': breakMinutes,
      'grace_minutes': graceMinutes,
      'crosses_midnight': crossesMidnight,
    });
  }

  Future<void> manualAttendanceOverride({
    required String orgId,
    required String userId,
    required String workDate,
    required DateTime clockInUtc,
    DateTime? clockOutUtc,
    required String note,
  }) async {
    await _client.from('attendance_records').insert({
      'org_id': orgId,
      'user_id': userId,
      'work_date': workDate,
      'clock_in_at': clockInUtc.toUtc().toIso8601String(),
      'clock_out_at': clockOutUtc?.toUtc().toIso8601String(),
      'inside_geofence': true,
      'source': 'admin_manual',
      'notes': note.trim(),
    });
  }

  Future<List<Map<String, dynamic>>> listAuditLogs(String orgId) async {
    final rows = await _client
        .from('audit_log')
        .select()
        .eq('org_id', orgId)
        .order('created_at', ascending: false)
        .limit(100);
    return List<Map<String, dynamic>>.from(rows);
  }
}
