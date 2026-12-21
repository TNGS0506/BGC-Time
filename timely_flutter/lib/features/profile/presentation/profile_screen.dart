import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../auth/data/auth_repository.dart';
import 'settings_controller.dart';

class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  Future<void> _showChangePasswordDialog(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context)!;
    final ctrl = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(l10n.changePassword),
        content: TextField(
          controller: ctrl,
          obscureText: true,
          decoration: InputDecoration(labelText: l10n.newPassword),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(l10n.cancel),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(l10n.save),
          ),
        ],
      ),
    );
    if (confirmed == true && ctrl.text.length >= 6) {
      await ref.read(authRepositoryProvider).changePassword(ctrl.text);
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(l10n.save)),
        );
      }
    }
    ctrl.dispose();
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final profile = ref.watch(authProfileProvider).valueOrNull;
    final settings = ref.watch(appSettingsProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.navProfile)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (profile != null)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      profile.fullName,
                      style: Theme.of(context)
                          .textTheme
                          .titleLarge
                          ?.copyWith(fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 4),
                    Text('${profile.position ?? ''} · ${profile.employeeCode ?? ''}'),
                    const SizedBox(height: 4),
                    Text(profile.email ?? profile.phone ?? ''),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 16),
          Card(
            child: Column(
              children: [
                ListTile(
                  title: Text(l10n.language),
                  trailing: SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'mn', label: Text('МН')),
                      ButtonSegment(value: 'en', label: Text('EN')),
                    ],
                    selected: {settings.localeCode},
                    onSelectionChanged: (s) =>
                        ref.read(appSettingsProvider.notifier).setLocale(s.first),
                  ),
                ),
                const Divider(height: 1),
                SwitchListTile(
                  title: Text(l10n.darkMode),
                  value: settings.themeMode == ThemeMode.dark,
                  onChanged: (v) =>
                      ref.read(appSettingsProvider.notifier).setDarkMode(v),
                ),
                const Divider(height: 1),
                SwitchListTile(
                  title: Text(l10n.biometricUnlock),
                  value: settings.biometricEnabled,
                  onChanged: (v) => ref
                      .read(appSettingsProvider.notifier)
                      .setBiometricEnabled(v),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.lock_reset),
                  title: Text(l10n.changePassword),
                  onTap: () => _showChangePasswordDialog(context, ref),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          OutlinedButton.icon(
            onPressed: () => ref.read(authProfileProvider.notifier).signOut(),
            icon: const Icon(Icons.logout),
            label: Text(l10n.logout),
          ),
        ],
      ),
    );
  }
}
