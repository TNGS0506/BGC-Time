import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import '../../../core/services/location_service.dart';
import '../../../core/utils/attendance_calculator.dart';
import '../../../core/utils/geofence_utils.dart';
import '../../../core/utils/timezone_utils.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../auth/data/auth_repository.dart';
import '../data/attendance_repository.dart';

class ClockScreen extends ConsumerStatefulWidget {
  const ClockScreen({super.key});

  @override
  ConsumerState<ClockScreen> createState() => _ClockScreenState();
}

class _ClockScreenState extends ConsumerState<ClockScreen> {
  final _locationService = LocationService();
  final _picker = ImagePicker();
  Timer? _ticker;
  DateTime _nowUtc = DateTime.now().toUtc();
  bool _busy = false;
  String? _feedback;
  bool _isError = false;

  static const _defaultShift = ShiftRule(
    startHour: 9,
    startMinute: 0,
    endHour: 18,
    endMinute: 0,
    breakMinutes: 60,
    graceMinutes: 10,
  );

  @override
  void initState() {
    super.initState();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() => _nowUtc = DateTime.now().toUtc());
    });
    // Attempt silent sync on screen mount
    ref.read(attendanceRepositoryProvider).flushOfflineQueue().then((_) {
      ref.invalidate(pendingSyncCountProvider);
    });
  }

  @override
  void dispose() {
    _ticker?.cancel();
    super.dispose();
  }

  Future<void> _handleClockAction() async {
    final l10n = AppLocalizations.of(context)!;
    final profile = ref.read(authProfileProvider).valueOrNull;
    if (profile == null) return;

    setState(() {
      _busy = true;
      _feedback = null;
      _isError = false;
    });

    try {
      final loc = await _locationService.captureCurrentPosition();
      final repo = ref.read(attendanceRepositoryProvider);
      final open = await ref.read(openAttendanceProvider.future);
      final allowed = await repo.getAllowedLocations(profile.orgId);
      final geofence = GeofenceUtils.evaluate(
        userLat: loc.latitude,
        userLng: loc.longitude,
        locations: allowed,
      );

      if (open == null) {
        if (!geofence.inside && !profile.remoteAllowed) {
          setState(() {
            _feedback =
                '${l10n.outsideGeofenceBlocked} (${geofence.distanceMeters.toStringAsFixed(0)} м)';
            _isError = true;
          });
          return;
        }

        // Optional selfie capture (check org policy in production)
        String? selfieUrl;
        final picked = await _picker.pickImage(
          source: ImageSource.camera,
          preferredCameraDevice: CameraDevice.front,
          maxWidth: 720,
          imageQuality: 75,
        );
        if (picked != null) {
          selfieUrl = await repo.uploadSelfie(
            orgId: profile.orgId,
            userId: profile.id,
            file: File(picked.path),
          );
        }

        final synced = await repo.clockIn(
          orgId: profile.orgId,
          userId: profile.id,
          shift: _defaultShift,
          lat: loc.latitude,
          lng: loc.longitude,
          insideGeofence: geofence.inside,
          isRemote: !geofence.inside && profile.remoteAllowed,
          isMockLocation: loc.isMocked,
          distanceMeters: geofence.distanceMeters.isFinite
              ? geofence.distanceMeters
              : null,
          workLocationId: geofence.nearestLocationId,
          selfieUrl: selfieUrl,
        );

        setState(() {
          _feedback = loc.isMocked
              ? l10n.mockLocationWarning
              : (synced ? l10n.geofenceInside : l10n.offlineSaved);
          _isError = loc.isMocked;
        });
      } else {
        final synced = await repo.clockOut(
          openRecord: open,
          shift: _defaultShift,
          lat: loc.latitude,
          lng: loc.longitude,
          distanceMeters: geofence.distanceMeters.isFinite
              ? geofence.distanceMeters
              : null,
        );
        setState(() {
          _feedback = synced ? l10n.statusShiftDone : l10n.offlineSaved;
        });
      }

      ref.invalidate(openAttendanceProvider);
      ref.invalidate(monthlyHistoryProvider);
      ref.invalidate(pendingSyncCountProvider);
    } on LocationPermissionException catch (e) {
      setState(() {
        _feedback = '${l10n.permissionDeniedLocation} (${e.message})';
        _isError = true;
      });
      if (e.permanentlyDenied && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(l10n.permissionDeniedLocation),
            action: SnackBarAction(
              label: l10n.openSettings,
              onPressed: _locationService.openSettings,
            ),
          ),
        );
      }
    } catch (e) {
      setState(() {
        _feedback = e.toString();
        _isError = true;
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final openAsync = ref.watch(openAttendanceProvider);
    final pendingCount = ref.watch(pendingSyncCountProvider).valueOrNull ?? 0;
    final localNow = TimezoneUtils.toOrgLocal(_nowUtc);
    final open = openAsync.valueOrNull;
    final isWorking = open != null;

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.appTitle),
        actions: [
          if (pendingCount > 0)
            Padding(
              padding: const EdgeInsets.only(right: 16),
              child: Center(
                child: Text(
                  l10n.pendingSyncBadge(pendingCount),
                  style: const TextStyle(
                    color: Color(0xFFD97706),
                    fontWeight: FontWeight.w600,
                    fontSize: 13,
                  ),
                ),
              ),
            ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          await ref.read(attendanceRepositoryProvider).flushOfflineQueue();
          ref.invalidate(openAttendanceProvider);
          ref.invalidate(pendingSyncCountProvider);
        },
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Center(
              child: Column(
                children: [
                  Text(
                    DateFormat('yyyy-MM-dd · EEEE').format(localNow),
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                  const SizedBox(height: 8),
                  Text(
                    DateFormat('HH:mm:ss').format(localNow),
                    style: Theme.of(context).textTheme.displayMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    isWorking
                        ? l10n.statusWorkingSince(
                            TimezoneUtils.formatTime(open.clockInAt),
                          )
                        : l10n.statusNotIn,
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                      color: isWorking
                          ? const Color(0xFF16A34A)
                          : Theme.of(context).colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 40),
            Center(
              child: SizedBox(
                width: 210,
                height: 210,
                child: ElevatedButton(
                  onPressed: _busy ? null : _handleClockAction,
                  style: ElevatedButton.styleFrom(
                    shape: const CircleBorder(),
                    backgroundColor: isWorking
                        ? const Color(0xFFDC2626)
                        : Theme.of(context).colorScheme.primary,
                    foregroundColor: Colors.white,
                    elevation: 6,
                  ),
                  child: _busy
                      ? const CircularProgressIndicator(color: Colors.white)
                      : Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              isWorking ? Icons.logout : Icons.fingerprint,
                              size: 48,
                            ),
                            const SizedBox(height: 12),
                            Text(
                              isWorking ? l10n.clockOut : l10n.clockIn,
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                fontSize: 18,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                ),
              ),
            ),
            if (_feedback != null) ...[
              const SizedBox(height: 24),
              Text(
                _feedback!,
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: _isError
                      ? const Color(0xFFDC2626)
                      : const Color(0xFF16A34A),
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
            const SizedBox(height: 36),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          l10n.todayShift,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          '09:00 – 18:00',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                    const Text('Asia/Ulaanbaatar (UTC+8)'),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
