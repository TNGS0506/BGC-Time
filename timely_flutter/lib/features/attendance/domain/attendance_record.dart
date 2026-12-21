class AttendanceRecord {
  const AttendanceRecord({
    required this.id,
    required this.orgId,
    required this.userId,
    required this.workDate,
    required this.clockInAt,
    this.clockOutAt,
    this.inLat,
    this.inLng,
    this.outLat,
    this.outLng,
    this.insideGeofence = false,
    this.isRemote = false,
    this.isMockLocation = false,
    this.selfieUrl,
    this.source = 'mobile',
    this.lateMinutes = 0,
    this.earlyLeaveMins = 0,
    this.workedMinutes = 0,
    this.overtimeMinutes = 0,
    this.notes,
    this.pendingSync = false,
  });

  final String id;
  final String orgId;
  final String userId;
  final String workDate;
  final DateTime clockInAt;
  final DateTime? clockOutAt;
  final double? inLat;
  final double? inLng;
  final double? outLat;
  final double? outLng;
  final bool insideGeofence;
  final bool isRemote;
  final bool isMockLocation;
  final String? selfieUrl;
  final String source;
  final int lateMinutes;
  final int earlyLeaveMins;
  final int workedMinutes;
  final int overtimeMinutes;
  final String? notes;
  final bool pendingSync;

  bool get isOpen => clockOutAt == null;

  factory AttendanceRecord.fromJson(Map<String, dynamic> json) =>
      AttendanceRecord(
        id: json['id'] as String,
        orgId: json['org_id'] as String,
        userId: json['user_id'] as String,
        workDate: json['work_date'] as String,
        clockInAt: DateTime.parse(json['clock_in_at'] as String).toUtc(),
        clockOutAt: json['clock_out_at'] == null
            ? null
            : DateTime.parse(json['clock_out_at'] as String).toUtc(),
        inLat: (json['in_lat'] as num?)?.toDouble(),
        inLng: (json['in_lng'] as num?)?.toDouble(),
        outLat: (json['out_lat'] as num?)?.toDouble(),
        outLng: (json['out_lng'] as num?)?.toDouble(),
        insideGeofence: (json['inside_geofence'] as bool?) ?? false,
        isRemote: (json['is_remote'] as bool?) ?? false,
        isMockLocation: (json['is_mock_location'] as bool?) ?? false,
        selfieUrl: json['selfie_url'] as String?,
        source: (json['source'] as String?) ?? 'mobile',
        lateMinutes: (json['late_minutes'] as int?) ?? 0,
        earlyLeaveMins: (json['early_leave_mins'] as int?) ?? 0,
        workedMinutes: (json['worked_minutes'] as int?) ?? 0,
        overtimeMinutes: (json['overtime_minutes'] as int?) ?? 0,
        notes: json['notes'] as String?,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'org_id': orgId,
        'user_id': userId,
        'work_date': workDate,
        'clock_in_at': clockInAt.toUtc().toIso8601String(),
        'clock_out_at': clockOutAt?.toUtc().toIso8601String(),
        'in_lat': inLat,
        'in_lng': inLng,
        'out_lat': outLat,
        'out_lng': outLng,
        'inside_geofence': insideGeofence,
        'is_remote': isRemote,
        'is_mock_location': isMockLocation,
        'selfie_url': selfieUrl,
        'source': source,
        'late_minutes': lateMinutes,
        'early_leave_mins': earlyLeaveMins,
        'worked_minutes': workedMinutes,
        'overtime_minutes': overtimeMinutes,
        'notes': notes,
      };
}
