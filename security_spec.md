# BGC Time — Firestore Security Specification

## 1. Data Invariants
- All authenticated writes require `request.auth != null` and `request.auth.token.email_verified == true`.
- Bootstrapped administrator email: `tengis.gantulga@gmail.com` (verified) OR membership in `/admins/{uid}`.
- PII (`email`, `phone`) is strictly isolated in `/users/{userId}/private/info` and readable/writable only by the owner or an admin.
- Employees can never self-assign `role: 'admin'`, modify salary/remote flags, or edit another user's attendance or requests.
- Only admins can create, update, or delete `/locations/{locationId}`, `/announcements/{announcementId}`, `/settings/org`, and `/admins/{userId}`.
- Job location geofence `radiusMeters` is bounded strictly between `20` and `5000` meters (UI defaults to `100` meters).
- Employees can create `/attendance/{recordId}` only with their own `userId`, and update only to close their open `clockOutIso` / `workedMinutes` / `earlyLeaveMinutes` / `overtimeMinutes` / `updatedAt`.
- Employees can create `/requests/{requestId}` only with `status: 'pending'` and cancel only while `status == 'pending'`.
- All `createdAt` / `updatedAt` timestamps must equal `request.time`.
- `/auditLogs/{logId}` is append-only by admins; updates and deletes are forbidden.
- Only admins and managers can create or switch off `/checkpoints/{checkpointId}`; name and position cannot be edited.
- The id of a `/checkpointTags/{tagCode}` document is the secret on the NFC tag. Employees can `get` a code they have read but cannot list codes.
- `/checkpointScans/{scanId}` needs a tag code that belongs to the named active checkpoint, and is append-only for everyone.
- `/trackPoints/{pointId}` must reference the writer's own attendance record. Only the owner, managers and admins can read tracks; finance cannot.

## 2. Adversarial "Dirty Dozen" Payloads (All MUST Return PERMISSION_DENIED)
1. Unauthenticated read of `/attendance`.
2. Unverified email spoof of `tengis.gantulga@gmail.com` creating `/locations/loc1`.
3. Employee creating `/users/{uid}` with `role: "admin"` (privilege escalation).
4. Employee creating `/users/{uid}` with shadow field `isSuperAdmin: true`.
5. Employee reading another user's `/users/{otherUid}/private/info` (PII leak).
6. Employee creating `/locations/bad` (non-admin geofence modification).
7. Admin creating `/locations/bad` with `radiusMeters: 999999` (out-of-bounds radius).
8. Employee creating `/attendance/spoof` with `userId: otherUid` (identity spoofing).
9. Employee updating `/attendance/{id}` to overwrite `clockInIso` or `lateMinutes` (tampering).
10. Employee creating `/requests/r1` with `status: "approved"` (state shortcutting).
11. Employee listing all `/attendance` without scoping `where('userId', '==', uid)` (query scraping).
12. Anyone attempting to update or delete `/auditLogs/{logId}` (audit tampering).

## Hourly check-ins
- A guard can create `/checkins/{attendanceId}_{slotMillis}` only for their own open attendance record, and only from 5 minutes before that hour until 55 minutes after it. Check-ins cannot be changed or deleted.
- Calls for help can be marked as handled once, by a manager or admin.
- `/checkinAudio/{checkinId}` needs the guard's `/recordingConsents/{uid}`. Only managers and admins can read it, and it can be deleted only after 90 days.
- The 3-minute sign-out is enforced by the app, not by these rules. The app skips it for employees who are clocked in.
