import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

class AppSettings {
  const AppSettings({
    this.localeCode = 'mn',
    this.themeMode = ThemeMode.light,
    this.biometricEnabled = false,
  });

  final String localeCode;
  final ThemeMode themeMode;
  final bool biometricEnabled;

  AppSettings copyWith({
    String? localeCode,
    ThemeMode? themeMode,
    bool? biometricEnabled,
  }) =>
      AppSettings(
        localeCode: localeCode ?? this.localeCode,
        themeMode: themeMode ?? this.themeMode,
        biometricEnabled: biometricEnabled ?? this.biometricEnabled,
      );
}

final appSettingsProvider =
    NotifierProvider<AppSettingsNotifier, AppSettings>(AppSettingsNotifier.new);

class AppSettingsNotifier extends Notifier<AppSettings> {
  static const _kLocale = 'timely_locale';
  static const _kDark = 'timely_dark';
  static const _kBio = 'timely_biometric';

  @override
  AppSettings build() {
    _load();
    return const AppSettings();
  }

  Future<void> _load() async {
    final prefs = await SharedPreferences.getInstance();
    state = AppSettings(
      localeCode: prefs.getString(_kLocale) ?? 'mn',
      themeMode: (prefs.getBool(_kDark) ?? false) ? ThemeMode.dark : ThemeMode.light,
      biometricEnabled: prefs.getBool(_kBio) ?? false,
    );
  }

  Future<void> setLocale(String code) async {
    state = state.copyWith(localeCode: code);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kLocale, code);
  }

  Future<void> setDarkMode(bool enabled) async {
    state = state.copyWith(
      themeMode: enabled ? ThemeMode.dark : ThemeMode.light,
    );
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_kDark, enabled);
  }

  Future<void> setBiometricEnabled(bool enabled) async {
    state = state.copyWith(biometricEnabled: enabled);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_kBio, enabled);
  }
}
