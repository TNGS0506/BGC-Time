import 'package:flutter_test/flutter_test.dart';
import 'package:timely/core/utils/attendance_calculator.dart';
import 'package:timely/core/utils/geofence_utils.dart';

void main() {
  const dayShift = ShiftRule(
    startHour: 9,
    startMinute: 0,
    endHour: 18,
    endMinute: 0,
    breakMinutes: 60,
    graceMinutes: 10,
  );

  const nightShift = ShiftRule(
    startHour: 22,
    startMinute: 0,
    endHour: 6,
    endMinute: 0,
    breakMinutes: 45,
    graceMinutes: 10,
    crossesMidnight: true,
  );

  group('AttendanceCalculator', () {
    test('on-time clock-in within grace window counts as 0 late minutes', () {
      // 09:08 Ulaanbaatar (UTC+8) = 01:08 UTC
      final inUtc = DateTime.utc(2026, 3, 2, 1, 8);
      final outUtc = DateTime.utc(2026, 3, 2, 10, 5); // 18:05 UB
      final res = AttendanceCalculator.calculate(
        clockInUtc: inUtc,
        clockOutUtc: outUtc,
        shift: dayShift,
      );
      expect(res.lateMinutes, 0);
      expect(res.earlyLeaveMinutes, 0);
      // 8h57m raw - 60m break = 7h57m (477 mins)
      expect(res.workedMinutes, 477);
    });

    test('late clock-in after grace period calculates minutes from shift start', () {
      // 09:25 UB = 01:25 UTC
      final inUtc = DateTime.utc(2026, 3, 2, 1, 25);
      final res = AttendanceCalculator.calculate(
        clockInUtc: inUtc,
        shift: dayShift,
      );
      expect(res.isLate, isTrue);
      expect(res.lateMinutes, 25);
    });

    test('early leave detected when clocking out before shift end', () {
      final inUtc = DateTime.utc(2026, 3, 2, 1, 0); // 09:00 UB
      final outUtc = DateTime.utc(2026, 3, 2, 9, 30); // 17:30 UB
      final res = AttendanceCalculator.calculate(
        clockInUtc: inUtc,
        clockOutUtc: outUtc,
        shift: dayShift,
      );
      expect(res.isEarlyLeave, isTrue);
      expect(res.earlyLeaveMinutes, 30);
    });

    test('overnight shift crossing midnight computes hours and overtime properly', () {
      // 22:00 UB (14:00 UTC) -> 06:30 UB next day (22:30 UTC)
      final inUtc = DateTime.utc(2026, 3, 2, 14, 0);
      final outUtc = DateTime.utc(2026, 3, 2, 22, 30);
      final res = AttendanceCalculator.calculate(
        clockInUtc: inUtc,
        clockOutUtc: outUtc,
        shift: nightShift,
      );
      // 8h30m raw (510m) - 45m break = 465m; scheduled = 435m => 30m OT
      expect(res.workedMinutes, 465);
      expect(res.overtimeMinutes, 30);
      expect(res.lateMinutes, 0);
      expect(res.earlyLeaveMinutes, 0);
    });
  });

  group('GeofenceUtils', () {
    const locations = [
      WorkLocationSpec(
        id: 'hq',
        name: 'Central Tower',
        latitude: 47.9185,
        longitude: 106.9176,
        radiusMeters: 150,
      ),
    ];

    test('detects inside geofence', () {
      final res = GeofenceUtils.evaluate(
        userLat: 47.9187,
        userLng: 106.9178,
        locations: locations,
      );
      expect(res.inside, isTrue);
      expect(res.nearestLocationId, 'hq');
    });

    test('detects outside geofence', () {
      final res = GeofenceUtils.evaluate(
        userLat: 47.9012,
        userLng: 106.9125,
        locations: locations,
      );
      expect(res.inside, isFalse);
      expect(res.distanceMeters, greaterThan(1500));
    });
  });
}
