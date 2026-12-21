import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'core/config/env.dart';
import 'core/router/app_router.dart';
import 'core/theme/app_theme.dart';
import 'features/profile/presentation/settings_controller.dart';
import 'l10n/generated/app_localizations.dart';

class TimelyApp extends ConsumerWidget {
  const TimelyApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(appRouterProvider);
    final settings = ref.watch(appSettingsProvider);

    if (!EnvConfig.isConfigured) {
      return MaterialApp(
        title: 'Timely',
        theme: AppTheme.light(),
        darkTheme: AppTheme.dark(),
        home: const _MissingConfigScreen(),
      );
    }

    return MaterialApp.router(
      title: 'Timely',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: settings.themeMode,
      locale: Locale(settings.localeCode),
      supportedLocales: const [Locale('mn'), Locale('en')],
      localizationsDelegates: const [
        AppLocalizations.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      routerConfig: router,
    );
  }
}

class _MissingConfigScreen extends StatelessWidget {
  const _MissingConfigScreen();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: const Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Timely — Configuration Required',
                  style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
                ),
                SizedBox(height: 12),
                Text(
                  'Copy .env.example to .env and set SUPABASE_URL and '
                  'SUPABASE_ANON_KEY, or pass them with --dart-define when '
                  'running Flutter.',
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
