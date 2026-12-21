/// Pure-Dart business rules for shift lateness, early leave, worked hours,
/// overtime, and overnight shifts crossing midnight.
class ShiftRule {
  const ShiftRule({
    required this.startHour,
    required this.startMinute,
    required this.endHour,
    required this.endMinute,
    required this.breakMinutes,
    required this.graceMinutes,
    this.crossesMidnight = false,
  });

  final int startHour;
  final int startMinute;
  final int endHour;
  final int endMinute;
  final int breakMinutes;
  final int graceMinutes;
  final bool crossesMidnight;

  /// Scheduled duration in minutes excluding unpaid break.
  int get scheduledMinutes {
    final startTotal = startHour * 60 + startMinute;
    var endTotal = endHour * 60 + endMinute;
    if (crossesMidnight || endTotal <= startTotal) {
      endTotal += 24 * 60;
    }
    final raw = endTotal - startTotal - breakMinutes;
    return raw < 0 ? 0 : raw;
  }

  factory ShiftRule.fromTimes({
    required String startTime,
    required String endTime,
    required int breakMinutes,
    required int graceMinutes,
    bool crossesMidnight = false,
  }) {
    final s = startTime.split(':');
    final e = endTime.split(':');
    return ShiftRule(
      startHour: int.parse(s[0]),
      startMinute: int.parse(s[1]),
      endHour: int.parse(e[0]),
      endMinute: int.parse(e[1]),
      breakMinutes: breakMinutes,
      graceMinutes: graceMinutes,
      crossesMidnight: crossesMidnight,
    );
  }
}

class AttendanceMetrics {
  const AttendanceMetrics({
    required this.lateMinutes,
    required this.earlyLeaveMinutes,
    required this.workedMinutes,
    required this.overtimeMinutes,
    required this.scheduledMinutes,
  });

  final int lateMinutes;
  final int earlyLeaveMinutes;
  final int workedMinutes;
  final int overtimeMinutes;
  final int scheduledMinutes;

  bool get isLate => lateMinutes > 0;
  bool get isEarlyLeave => earlyLeaveMinutes > 0;
  double get workedHours => workedMinutes / 60.0;
  double get overtimeHours => overtimeMinutes / 60.0;
}

class AttendanceCalculator {
  AttendanceCalculator._();

  /// Computes attendance metrics from UTC timestamps converted with [tzOffset].
  /// Asia/Ulaanbaatar is UTC+8 (no DST).
  static AttendanceMetrics calculate({
    required DateTime clockInUtc,
    DateTime? clockOutUtc,
    required ShiftRule shift,
    Duration tzOffset = const Duration(hours: 8),
  }) {
    final inLocal = clockInUtc.toUtc().add(tzOffset);
    final shiftStart = DateTime.utc(
      inLocal.year,
      inLocal.month,
      inLocal.day,
      shift.startHour,
      shift.startMinute,
    );

    // For overnight shifts where the employee clocks in shortly after midnight
    DateTime adjustedStart = shiftStart;
    if (shift.crossesMidnight && inLocal.hour < 12 && shift.startHour >= 12) {
      adjustedStart = shiftStart.subtract(const Duration(days: 1));
    }

    var shiftEnd = DateTime.utc(
      adjustedStart.year,
      adjustedStart.month,
      adjustedStart.day,
      shift.endHour,
      shift.endMinute,
    );
    if (shift.crossesMidnight || !shiftEnd.isAfter(adjustedStart)) {
      shiftEnd = shiftEnd.add(const Duration(days: 1));
    }

    // Lateness: later than shift start + grace minutes
    final graceDeadline = adjustedStart.add(Duration(minutes: shift.graceMinutes));
    final lateMinutes = inLocal.isAfter(graceDeadline)
        ? inLocal.difference(adjustedStart).inMinutes
        : 0;

    if (clockOutUtc == null) {
      return AttendanceMetrics(
        lateMinutes: lateMinutes,
        earlyLeaveMinutes: 0,
        workedMinutes: 0,
        overtimeMinutes: 0,
        scheduledMinutes: shift.scheduledMinutes,
      );
    }

    final outLocal = clockOutUtc.toUtc().add(tzOffset);
    if (!outLocal.isAfter(inLocal)) {
      return AttendanceMetrics(
        lateMinutes: lateMinutes,
        earlyLeaveMinutes: 0,
        workedMinutes: 0,
        overtimeMinutes: 0,
        scheduledMinutes: shift.scheduledMinutes,
      );
    }

    final rawWorked = outLocal.difference(inLocal).inMinutes;
    // Subtract unpaid break only when employee worked longer than break + 60m
    final netWorked = rawWorked > shift.breakMinutes + 60
        ? rawWorked - shift.breakMinutes
        : rawWorked;

    final earlyLeaveMinutes = outLocal.isBefore(shiftEnd)
        ? shiftEnd.difference(outLocal).inMinutes
        : 0;

    final scheduled = shift.scheduledMinutes;
    final overtimeMinutes = netWorked > scheduled ? netWorked - scheduled : 0;

    return AttendanceMetrics(
      lateMinutes: lateMinutes,
      earlyLeaveMinutes: earlyLeaveMinutes,
      workedMinutes: netWorked < 0 ? 0 : netWorked,
      overtimeMinutes: overtimeMinutes,
      scheduledMinutes: scheduled,
    );
  }
}
