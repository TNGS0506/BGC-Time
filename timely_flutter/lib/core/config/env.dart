import 'package:flutter/foundation.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';

/// Reads runtime configuration from --dart-define or .env file.
/// Never hardcode credentials in source control.
class EnvConfig {
  EnvConfig._();

  static String get supabaseUrl {
    const defined = String.fromEnvironment('SUPABASE_URL');
    if (defined.isNotEmpty) return defined;
    return dotenv.env['SUPABASE_URL'] ?? '';
  }

  static String get supabaseAnonKey {
    const defined = String.fromEnvironment('SUPABASE_ANON_KEY');
    if (defined.isNotEmpty) return defined;
    return dotenv.env['SUPABASE_ANON_KEY'] ?? '';
  }

  static String get defaultTimezone {
    const defined = String.fromEnvironment('DEFAULT_TIMEZONE');
    if (defined.isNotEmpty) return defined;
    return dotenv.env['DEFAULT_TIMEZONE'] ?? 'Asia/Ulaanbaatar';
  }

  static String get defaultLocale {
    const defined = String.fromEnvironment('DEFAULT_LOCALE');
    if (defined.isNotEmpty) return defined;
    return dotenv.env['DEFAULT_LOCALE'] ?? 'mn';
  }

  static bool get isConfigured =>
      supabaseUrl.isNotEmpty &&
      supabaseAnonKey.isNotEmpty &&
      !supabaseUrl.contains('YOUR_PROJECT_REF');

  static Future<void> load() async {
    try {
      await dotenv.load(fileName: '.env');
    } catch (e) {
      if (kDebugMode) {
        debugPrint('EnvConfig: .env not loaded ($e); relying on --dart-define.');
      }
    }
  }
}
