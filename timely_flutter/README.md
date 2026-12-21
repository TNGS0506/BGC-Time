# Timely — Employee Time-Attendance & Reporting App (Mongolia)

A cross-platform Flutter 3.x (Dart 3, Material 3) mobile application for companies in Mongolia using Supabase (PostgreSQL + Auth + Row Level Security + Storage), Riverpod, and `go_router`.

## Project Structure

```text
timely_flutter/
├── android/app/
│   ├── build.gradle              # minSdk 23, compileSdk 35, Java 17 desugaring
│   └── src/main/AndroidManifest.xml
├── ios/
│   ├── Podfile                   # iOS 13.0 minimum
│   └── Runner/Info.plist         # Location, Camera, Photos, Face ID descriptions
├── lib/
│   ├── main.dart
│   ├── app.dart
│   ├── l10n/
│   │   ├── app_mn.arb            # Mongolian (Cyrillic) — default
│   │   └── app_en.arb            # English
│   ├── core/
│   │   ├── config/env.dart
│   │   ├── router/app_router.dart
│   │   ├── theme/app_theme.dart
│   │   ├── services/
│   │   │   ├── biometric_service.dart
│   │   │   ├── export_service.dart
│   │   │   ├── location_service.dart
│   │   │   ├── notification_service.dart
│   │   │   └── offline_queue_service.dart
│   │   └── utils/
│   │       ├── attendance_calculator.dart
│   │       ├── geofence_utils.dart
│   │       ├── payroll_calculator.dart
│   │       └── timezone_utils.dart
│   └── features/
│       ├── auth/         (domain, data, presentation)
│       ├── attendance/   (domain, data, presentation)
│       ├── requests/     (domain, data, presentation)
│       ├── payroll/      (presentation)
│       ├── profile/      (presentation)
│       └── admin/        (data, presentation)
├── supabase/
│   └── schema.sql                # Full DDL, RLS policies, triggers, functions & seed data
├── test/
│   ├── attendance_calculator_test.dart
│   ├── payroll_calculator_test.dart
│   └── offline_sync_queue_test.dart
├── .env.example
├── analysis_options.yaml
├── l10n.yaml
└── pubspec.yaml
```

## 1. Create the Supabase Backend Project

1. Go to [supabase.com](https://supabase.com) and create a new project (choose `ap-northeast-1` Tokyo or `ap-southeast-1` Singapore for low latency from Mongolia).
2. Open **SQL Editor → New Query**, paste the full contents of `supabase/schema.sql`, and click **Run**.
   - This creates all normalized tables, indexes, enums, foreign keys, RLS policies, audit triggers, request approval triggers, storage buckets (`attendance-selfies`, `request-attachments`), and demo organization **Монгол Тек ХХК**.
3. Go to **Authentication → Users** and create the four demo users (password `TimelyDemo2026!`):
   - `admin@mongoltech.mn` (Admin / HR)
   - `batbold@mongoltech.mn` (Employee — Engineering)
   - `sarantuya@mongoltech.mn` (Employee — Finance, remote allowed)
   - `temuulen@mongoltech.mn` (Employee — Operations)
4. Run the commented `INSERT INTO profiles ...` SQL block at the bottom of `supabase/schema.sql` to link those four Auth users to the demo organization.
5. In **Authentication → URL Configuration**, add redirect URL `mn.timely.app://auth-callback`.

## 2. Configure Environment Variables

Copy `.env.example` to `.env` inside `timely_flutter/` and fill in your Supabase URL and Anon Key (found in **Project Settings → API**):

```bash
cp .env.example .env
```

Or pass values at build/run time without a `.env` file:

```bash
flutter run \
  --dart-define=SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Never commit `.env` to git.

## 3. Run Locally & Generate Localizations

```bash
cd timely_flutter
flutter pub get
flutter gen-l10n
flutter analyze
flutter test
flutter run
```

## 4. Build an Android APK for Direct Installation

```bash
flutter build apk --release \
  --dart-define=SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

The APK will be generated at `build/app/outputs/flutter-apk/app-release.apk`.
Transfer it to your Android phones and allow **Install unknown apps** when prompted.

> For production distribution, generate a permanent release keystore with `keytool`, configure `signingConfigs.release` in `android/app/build.gradle`, and keep your keystore private.

## 5. Install on iPhone with a Free Apple ID (No App Store)

1. On a Mac with Xcode installed, run `cd ios && pod install && cd ..`.
2. Open `ios/Runner.xcworkspace` in Xcode.
3. Select the **Runner** target → **Signing & Capabilities**.
4. Check **Automatically manage signing**, select your **Personal Team** (free Apple ID), and change **Bundle Identifier** to something unique (e.g. `mn.yourcompany.timely`).
5. Connect your iPhone via USB, select it as the run destination, and press **Run (Cmd+R)**.
6. On the iPhone, open **Settings → General → VPN & Device Management → Developer App**, tap your Apple ID, and tap **Trust**.
7. **Free Apple ID limitation**: Apple requires re-running from Xcode to re-sign the app every **7 days**.

## 6. Optional Push Notifications (FCM)

Local shift reminders work out of the box via `flutter_local_notifications`. To add remote push notifications:
1. Create a Firebase project and add your Android (`google-services.json`) and iOS (`GoogleService-Info.plist`) apps.
2. Add `firebase_core` and `firebase_messaging` to `pubspec.yaml`.
3. Note: iOS push notifications require a **paid** Apple Developer account ($99/yr); free Apple IDs do not support APNs.
4. Store each user's FCM token in a `device_tokens` table and trigger messages from a Supabase Edge Function on `requests` or `announcements` inserts.

## Known Limitations & Honest Verification Notes

- **Build verification**: Flutter and Dart SDKs are **not installed** in the container that generated this repository, so `flutter pub get`, `flutter gen-l10n`, `flutter analyze`, and `flutter test` could not be executed here. Run those commands on your local workstation after cloning.
- **Native runner scaffolds**: Complete `AndroidManifest.xml`, `android/app/build.gradle`, `ios/Runner/Info.plist`, and `ios/Podfile` are included. If you need Gradle wrapper scripts or Xcode `.xcodeproj` files, run `flutter create . --org mn.timely --project-name timely` inside `timely_flutter/` before running `flutter pub get` (keep the provided `lib/`, `test/`, `supabase/`, `Info.plist`, and `AndroidManifest.xml`).
- **Mock-location detection**: Android reports `position.isMocked` reliably via `geolocator`. iOS does not expose mock-location flags to non-jailbroken apps.
- **PDF Cyrillic fonts**: The default `pdf` package Helvetica font has limited Cyrillic glyphs. For production Mongolian PDF timesheets, bundle a TrueType font such as `NotoSans-Regular.ttf` in `assets/fonts/` and pass it to `pw.ThemeData.withFont(...)`.
- **SMS OTP provider**: Phone login uses Supabase Auth. To send real SMS OTP codes to Mongolian numbers (`+976`), configure a supported provider (Twilio / Vonage / custom SMS hook) in Supabase Authentication settings.
- **Free Apple ID signing**: Expires after 7 days and does not allow remote APNs push notifications.
