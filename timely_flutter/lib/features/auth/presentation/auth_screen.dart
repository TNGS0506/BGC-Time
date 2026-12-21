import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/services/biometric_service.dart';
import '../../../l10n/generated/app_localizations.dart';
import '../../profile/presentation/settings_controller.dart';
import '../data/auth_repository.dart';

enum _AuthMode { login, registerCompany, acceptInvite }

class AuthScreen extends ConsumerStatefulWidget {
  const AuthScreen({super.key});

  @override
  ConsumerState<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends ConsumerState<AuthScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _companyCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  final _inviteCtrl = TextEditingController();

  _AuthMode _mode = _AuthMode.login;
  bool _usePhone = false;
  bool _obscure = true;
  bool _biometricAvailable = false;
  String? _inviteVerifiedMessage;

  @override
  void initState() {
    super.initState();
    BiometricService().isAvailable().then((ok) {
      if (mounted) setState(() => _biometricAvailable = ok);
    });
  }

  @override
  void dispose() {
    _emailCtrl.dispose();
    _phoneCtrl.dispose();
    _passwordCtrl.dispose();
    _companyCtrl.dispose();
    _nameCtrl.dispose();
    _inviteCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    final notifier = ref.read(authProfileProvider.notifier);

    if (_mode == _AuthMode.login) {
      if (_usePhone) {
        await notifier.signInWithPhone(_phoneCtrl.text, _passwordCtrl.text);
      } else {
        await notifier.signInWithEmail(_emailCtrl.text, _passwordCtrl.text);
      }
    } else if (_mode == _AuthMode.registerCompany) {
      await notifier.registerCompany(
        companyName: _companyCtrl.text,
        fullName: _nameCtrl.text,
        email: _emailCtrl.text,
        phone: _phoneCtrl.text,
        password: _passwordCtrl.text,
      );
    } else {
      final repo = ref.read(authRepositoryProvider);
      try {
        final info = await repo.verifyInviteCode(_inviteCtrl.text);
        if (mounted) {
          setState(() {
            _inviteVerifiedMessage =
                '${info['full_name']} (${info['email'] ?? ''})';
          });
        }
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(e.toString())),
          );
        }
      }
    }
  }

  Future<void> _biometricSignIn() async {
    final l10n = AppLocalizations.of(context)!;
    final ok = await BiometricService().authenticate(l10n.biometricReason);
    if (ok && mounted) {
      ref.invalidate(authProfileProvider);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final authState = ref.watch(authProfileProvider);
    final settings = ref.watch(appSettingsProvider);

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          l10n.appTitle,
                          style: Theme.of(context)
                              .textTheme
                              .headlineMedium
                              ?.copyWith(
                                fontWeight: FontWeight.w700,
                                color: Theme.of(context).colorScheme.primary,
                              ),
                        ),
                        SegmentedButton<String>(
                          segments: const [
                            ButtonSegment(value: 'mn', label: Text('МН')),
                            ButtonSegment(value: 'en', label: Text('EN')),
                          ],
                          selected: {settings.localeCode},
                          onSelectionChanged: (s) =>
                              ref.read(appSettingsProvider.notifier).setLocale(s.first),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      l10n.appSubtitle,
                      style: Theme.of(context).textTheme.bodyMedium,
                    ),
                    const SizedBox(height: 28),
                    if (_mode == _AuthMode.login) ...[
                      SegmentedButton<bool>(
                        segments: [
                          ButtonSegment(value: false, label: Text(l10n.emailTab)),
                          ButtonSegment(value: true, label: Text(l10n.phoneTab)),
                        ],
                        selected: {_usePhone},
                        onSelectionChanged: (s) =>
                            setState(() => _usePhone = s.first),
                      ),
                      const SizedBox(height: 16),
                    ],
                    if (_mode == _AuthMode.registerCompany) ...[
                      TextFormField(
                        controller: _companyCtrl,
                        decoration:
                            InputDecoration(labelText: l10n.companyNameLabel),
                        validator: (v) =>
                            v == null || v.trim().isEmpty ? l10n.companyNameLabel : null,
                      ),
                      const SizedBox(height: 12),
                      TextFormField(
                        controller: _nameCtrl,
                        decoration: InputDecoration(labelText: l10n.fullNameLabel),
                        validator: (v) =>
                            v == null || v.trim().isEmpty ? l10n.fullNameLabel : null,
                      ),
                      const SizedBox(height: 12),
                    ],
                    if (_mode == _AuthMode.acceptInvite) ...[
                      TextFormField(
                        controller: _inviteCtrl,
                        decoration:
                            InputDecoration(labelText: l10n.inviteCodeLabel),
                        textCapitalization: TextCapitalization.characters,
                        validator: (v) =>
                            v == null || v.trim().isEmpty ? l10n.inviteCodeLabel : null,
                      ),
                      if (_inviteVerifiedMessage != null) ...[
                        const SizedBox(height: 12),
                        Text(
                          _inviteVerifiedMessage!,
                          style: const TextStyle(color: Color(0xFF16A34A)),
                        ),
                      ],
                    ] else ...[
                      if (_usePhone && _mode == _AuthMode.login)
                        TextFormField(
                          controller: _phoneCtrl,
                          keyboardType: TextInputType.phone,
                          decoration: InputDecoration(
                            labelText: l10n.phoneLabel,
                            hintText: '+97699112233',
                          ),
                          validator: (v) =>
                              v == null || v.trim().length < 8 ? l10n.phoneLabel : null,
                        )
                      else
                        TextFormField(
                          controller: _emailCtrl,
                          keyboardType: TextInputType.emailAddress,
                          decoration: InputDecoration(labelText: l10n.emailLabel),
                          validator: (v) =>
                              v == null || !v.contains('@') ? l10n.emailLabel : null,
                        ),
                      if (_mode == _AuthMode.registerCompany) ...[
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _phoneCtrl,
                          keyboardType: TextInputType.phone,
                          decoration: InputDecoration(labelText: l10n.phoneLabel),
                        ),
                      ],
                      const SizedBox(height: 12),
                      TextFormField(
                        controller: _passwordCtrl,
                        obscureText: _obscure,
                        decoration: InputDecoration(
                          labelText: l10n.passwordLabel,
                          suffixIcon: IconButton(
                            onPressed: () => setState(() => _obscure = !_obscure),
                            icon: Icon(_obscure
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined),
                          ),
                        ),
                        validator: (v) =>
                            v == null || v.length < 6 ? l10n.passwordLabel : null,
                      ),
                    ],
                    if (authState.hasError) ...[
                      const SizedBox(height: 12),
                      Text(
                        authState.error.toString(),
                        style: TextStyle(
                          color: Theme.of(context).colorScheme.error,
                          fontSize: 13,
                        ),
                      ),
                    ],
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: authState.isLoading ? null : _submit,
                      child: authState.isLoading
                          ? const SizedBox(
                              height: 20,
                              width: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : Text(
                              _mode == _AuthMode.login
                                  ? l10n.signIn
                                  : _mode == _AuthMode.registerCompany
                                      ? l10n.registerCompany
                                      : l10n.acceptInvite,
                            ),
                    ),
                    if (_mode == _AuthMode.login &&
                        _biometricAvailable &&
                        settings.biometricEnabled) ...[
                      const SizedBox(height: 12),
                      OutlinedButton.icon(
                        onPressed: _biometricSignIn,
                        icon: const Icon(Icons.fingerprint),
                        label: Text(l10n.biometricUnlock),
                      ),
                    ],
                    const SizedBox(height: 16),
                    Wrap(
                      alignment: WrapAlignment.center,
                      spacing: 12,
                      children: [
                        if (_mode != _AuthMode.login)
                          TextButton(
                            onPressed: () => setState(() => _mode = _AuthMode.login),
                            child: Text(l10n.signIn),
                          ),
                        if (_mode != _AuthMode.registerCompany)
                          TextButton(
                            onPressed: () =>
                                setState(() => _mode = _AuthMode.registerCompany),
                            child: Text(l10n.registerCompany),
                          ),
                        if (_mode != _AuthMode.acceptInvite)
                          TextButton(
                            onPressed: () =>
                                setState(() => _mode = _AuthMode.acceptInvite),
                            child: Text(l10n.acceptInvite),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
