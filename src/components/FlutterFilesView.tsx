import { useState } from 'react';
import { Check, Copy, FileCode2, Folder } from 'lucide-react';
import { Locale } from '../data/timelyData';

const FILES = [
  { path: 'timely_flutter/supabase/schema.sql', role: 'Full Postgres DDL, 17 tables, RLS, triggers, functions & demo seed data' },
  { path: 'timely_flutter/pubspec.yaml', role: 'Riverpod, go_router, supabase_flutter, geolocator, local_auth, sqflite, pdf, csv, flutter_map' },
  { path: 'timely_flutter/l10n.yaml', role: 'gen-l10n config (Mongolian Cyrillic template default)' },
  { path: 'timely_flutter/lib/l10n/app_mn.arb', role: 'Mongolian (Cyrillic) localization strings' },
  { path: 'timely_flutter/lib/l10n/app_en.arb', role: 'English localization strings' },
  { path: 'timely_flutter/lib/core/config/env.dart', role: 'Reads SUPABASE_URL & SUPABASE_ANON_KEY via dart-define or .env' },
  { path: 'timely_flutter/lib/core/utils/attendance_calculator.dart', role: 'Lateness, early leave, break subtraction, overnight midnight shifts' },
  { path: 'timely_flutter/lib/core/utils/payroll_calculator.dart', role: 'Mongolia NDSh 11.5%, HHOAT 10%, tax credit, OT, late deductions' },
  { path: 'timely_flutter/lib/core/utils/geofence_utils.dart', role: 'Haversine GPS radius check against allowed workplaces' },
  { path: 'timely_flutter/lib/core/services/offline_queue_service.dart', role: 'SQLite offline queue + FIFO idempotent sync runner' },
  { path: 'timely_flutter/lib/core/services/export_service.dart', role: 'UTF-8 BOM CSV & landscape A4 PDF export via OS share sheet' },
  { path: 'timely_flutter/lib/features/auth/', role: 'Email/phone login, company registration, invite code, biometric unlock' },
  { path: 'timely_flutter/lib/features/attendance/', role: 'Clock screen, geofence, selfie, mock-GPS flag, history calendar' },
  { path: 'timely_flutter/lib/features/requests/', role: 'Leave, overtime, business trip, forgot-to-clock requests' },
  { path: 'timely_flutter/lib/features/payroll/', role: 'Read-only employee monthly salary breakdown' },
  { path: 'timely_flutter/lib/features/admin/', role: 'Live dashboard map, employees, requests inbox, reports, payroll, settings' },
  { path: 'timely_flutter/test/attendance_calculator_test.dart', role: 'Unit tests for shifts, lateness, overnight & geofencing' },
  { path: 'timely_flutter/test/payroll_calculator_test.dart', role: 'Unit tests for NDSh, HHOAT, OT & late deductions' },
  { path: 'timely_flutter/test/offline_sync_queue_test.dart', role: 'Unit tests for offline deduplication & 23505 safety' },
  { path: 'timely_flutter/android/app/src/main/AndroidManifest.xml', role: 'Location, camera, biometric, notifications, deep links' },
  { path: 'timely_flutter/android/app/build.gradle', role: 'minSdk 23, compileSdk 35, Java 17 desugaring' },
  { path: 'timely_flutter/ios/Runner/Info.plist', role: 'Location, camera, photos, Face ID descriptions & URL scheme' },
  { path: 'timely_flutter/ios/Podfile', role: 'iOS 13.0 minimum deployment target' },
  { path: 'timely_flutter/README.md', role: 'Supabase setup, APK build, free Apple ID install & known limitations' },
];

const COMMANDS = `cd timely_flutter
cp .env.example .env
# Edit .env with your SUPABASE_URL and SUPABASE_ANON_KEY

flutter pub get
flutter gen-l10n
flutter analyze
flutter test

# Build Android APK for direct sideloading
flutter build apk --release \\
  --dart-define=SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co \\
  --dart-define=SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY`;

export function FlutterFilesView({ locale }: { locale: Locale }) {
  const [copied, setCopied] = useState(false);

  const copyCommands = () => {
    navigator.clipboard.writeText(COMMANDS);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
          <Folder className="w-4 h-4 text-blue-600" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {locale === 'mn'
              ? 'Үүсгэсэн Flutter төслийн бүтэц'
              : 'Generated Flutter Project Files'}
          </h3>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {FILES.map((f) => (
            <div key={f.path} className="px-6 py-3 flex items-start gap-3">
              <FileCode2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-mono-num text-xs font-medium text-slate-900 dark:text-slate-100 break-all">
                  {f.path}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {f.role}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="lg:col-span-5 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {locale === 'mn' ? 'Ажиллуулах коммандууд' : 'Run & Build Commands'}
            </h3>
            <button
              onClick={copyCommands}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? (locale === 'mn' ? 'Хуулсан' : 'Copied') : (locale === 'mn' ? 'Хуулах' : 'Copy')}
            </button>
          </div>
          <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono-num text-xs overflow-x-auto leading-relaxed">
            {COMMANDS}
          </pre>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
            {locale === 'mn' ? 'Гар аргаар хийх алхмууд' : 'Manual Setup Checklist'}
          </h4>
          <p>1. {locale === 'mn' ? 'Supabase төсөл үүсгээд supabase/schema.sql-ийг SQL Editor дээр ажиллуулах.' : 'Create a Supabase project and run supabase/schema.sql in the SQL Editor.'}</p>
          <p>2. {locale === 'mn' ? 'Authentication → Users хэсэгт 4 демо хэрэглэгчийг үүсгээд profiles хүснэгттэй холбох.' : 'Create the 4 demo users in Authentication → Users and run the profile linkage snippet.'}</p>
          <p>3. {locale === 'mn' ? '.env файлд SUPABASE_URL, SUPABASE_ANON_KEY утгуудыг бөглөх.' : 'Fill SUPABASE_URL and SUPABASE_ANON_KEY in .env (or pass via --dart-define).'}</p>
          <p>4. {locale === 'mn' ? 'flutter build apk --release командаар Android APK үүсгэх.' : 'Build the Android APK with flutter build apk --release.'}</p>
          <p>5. {locale === 'mn' ? 'iPhone дээр Xcode Personal Team (үнэгүй Apple ID)-аар гарын үсэг зурж 7 хоног тутам шинэчлэн суулгах.' : 'Sign for iPhone in Xcode using your free Apple ID Personal Team (re-sign every 7 days).'}</p>
        </div>
      </div>
    </div>
  );
}
