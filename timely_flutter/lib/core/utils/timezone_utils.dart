import 'package:intl/intl.dart';

/// Timezone helpers keeping all storage in UTC and display in org timezone.
class TimezoneUtils {
  TimezoneUtils._();

  static const Duration defaultOffset = Duration(hours: 8); // Asia/Ulaanbaatar

  static DateTime toOrgLocal(DateTime utcTime, {Duration offset = defaultOffset}) {
    return utcTime.toUtc().add(offset);
  }

  static String formatTime(DateTime utcTime, {Duration offset = defaultOffset}) {
    return DateFormat('HH:mm').format(toOrgLocal(utcTime, offset: offset));
  }

  static String formatDate(DateTime utcTime, {Duration offset = defaultOffset}) {
    return DateFormat('yyyy-MM-dd').format(toOrgLocal(utcTime, offset: offset));
  }

  static String formatDateTime(DateTime utcTime, {Duration offset = defaultOffset}) {
    return DateFormat('yyyy-MM-dd HH:mm').format(toOrgLocal(utcTime, offset: offset));
  }

  static String formatMinutes(int minutes) {
    final h = minutes ~/ 60;
    final m = minutes % 60;
    return '${h}ц ${m.toString().padLeft(2, '0')}м';
  }
}
