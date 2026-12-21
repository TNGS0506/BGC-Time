import 'dart:math' as math;

/// Pure-Dart Haversine distance & geofence evaluation helper.
class GeofenceResult {
  const GeofenceResult({
    required this.inside,
    required this.distanceMeters,
    this.nearestLocationId,
    this.nearestLocationName,
  });

  final bool inside;
  final double distanceMeters;
  final String? nearestLocationId;
  final String? nearestLocationName;
}

class WorkLocationSpec {
  const WorkLocationSpec({
    required this.id,
    required this.name,
    required this.latitude,
    required this.longitude,
    required this.radiusMeters,
  });

  final String id;
  final String name;
  final double latitude;
  final double longitude;
  final int radiusMeters;
}

class GeofenceUtils {
  GeofenceUtils._();

  static const double _earthRadiusMeters = 6371000.0;

  /// Great-circle distance in meters using Haversine formula.
  static double distanceMeters({
    required double lat1,
    required double lng1,
    required double lat2,
    required double lng2,
  }) {
    final dLat = _degToRad(lat2 - lat1);
    final dLng = _degToRad(lng2 - lng1);
    final a = math.sin(dLat / 2) * math.sin(dLat / 2) +
        math.cos(_degToRad(lat1)) *
            math.cos(_degToRad(lat2)) *
            math.sin(dLng / 2) *
            math.sin(dLng / 2);
    final c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a));
    return _earthRadiusMeters * c;
  }

  /// Evaluates user GPS coordinates against all allowed workplace geofences.
  static GeofenceResult evaluate({
    required double userLat,
    required double userLng,
    required List<WorkLocationSpec> locations,
  }) {
    if (locations.isEmpty) {
      return const GeofenceResult(inside: false, distanceMeters: double.infinity);
    }

    WorkLocationSpec? nearest;
    double minDistance = double.infinity;

    for (final loc in locations) {
      final d = distanceMeters(
        lat1: userLat,
        lng1: userLng,
        lat2: loc.latitude,
        lng2: loc.longitude,
      );
      if (d < minDistance) {
        minDistance = d;
        nearest = loc;
      }
      if (d <= loc.radiusMeters) {
        return GeofenceResult(
          inside: true,
          distanceMeters: d,
          nearestLocationId: loc.id,
          nearestLocationName: loc.name,
        );
      }
    }

    return GeofenceResult(
      inside: false,
      distanceMeters: minDistance,
      nearestLocationId: nearest?.id,
      nearestLocationName: nearest?.name,
    );
  }

  static double _degToRad(double deg) => deg * (math.pi / 180.0);
}
