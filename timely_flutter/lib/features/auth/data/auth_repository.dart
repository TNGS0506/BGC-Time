import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../domain/user_profile.dart';

final supabaseClientProvider = Provider<SupabaseClient>(
  (ref) => Supabase.instance.client,
);

final authRepositoryProvider = Provider<AuthRepository>(
  (ref) => AuthRepository(ref.watch(supabaseClientProvider)),
);

final authProfileProvider = AsyncNotifierProvider<AuthProfileNotifier, UserProfile?>(
  AuthProfileNotifier.new,
);

class AuthProfileNotifier extends AsyncNotifier<UserProfile?> {
  @override
  Future<UserProfile?> build() async {
    final repo = ref.watch(authRepositoryProvider);
    return repo.getCurrentProfile();
  }

  Future<void> signInWithEmail(String email, String password) async {
    state = const AsyncLoading();
    state = await AsyncValue.guard(() async {
      final repo = ref.read(authRepositoryProvider);
      await repo.signInWithEmail(email, password);
      return repo.getCurrentProfile();
    });
  }

  Future<void> signInWithPhone(String phone, String password) async {
    state = const AsyncLoading();
    state = await AsyncValue.guard(() async {
      final repo = ref.read(authRepositoryProvider);
      await repo.signInWithPhone(phone, password);
      return repo.getCurrentProfile();
    });
  }

  Future<void> registerCompany({
    required String companyName,
    required String fullName,
    required String email,
    required String phone,
    required String password,
  }) async {
    state = const AsyncLoading();
    state = await AsyncValue.guard(() async {
      final repo = ref.read(authRepositoryProvider);
      await repo.registerCompany(
        companyName: companyName,
        fullName: fullName,
        email: email,
        phone: phone,
        password: password,
      );
      return repo.getCurrentProfile();
    });
  }

  Future<void> signOut() async {
    await ref.read(authRepositoryProvider).signOut();
    state = const AsyncData(null);
  }
}

class AuthRepository {
  AuthRepository(this._client);
  final SupabaseClient _client;

  Future<UserProfile?> getCurrentProfile() async {
    final user = _client.auth.currentUser;
    if (user == null) return null;
    final data = await _client
        .from('profiles')
        .select()
        .eq('id', user.id)
        .maybeSingle();
    if (data == null) return null;
    return UserProfile.fromJson(data);
  }

  Future<void> signInWithEmail(String email, String password) async {
    await _client.auth.signInWithPassword(
      email: email.trim(),
      password: password,
    );
  }

  Future<void> signInWithPhone(String phone, String password) async {
    await _client.auth.signInWithPassword(
      phone: phone.trim(),
      password: password,
    );
  }

  Future<void> registerCompany({
    required String companyName,
    required String fullName,
    required String email,
    required String phone,
    required String password,
  }) async {
    await _client.auth.signUp(
      email: email.trim(),
      password: password,
    );
    await _client.rpc('register_company', params: {
      'p_org_name': companyName.trim(),
      'p_full_name': fullName.trim(),
      'p_phone': phone.trim(),
      'p_timezone': 'Asia/Ulaanbaatar',
      'p_locale': 'mn',
    });
  }

  Future<Map<String, dynamic>> verifyInviteCode(String code) async {
    final res = await _client.rpc('accept_employee_invite', params: {
      'p_invite_code': code.trim(),
    });
    return Map<String, dynamic>.from(res as Map);
  }

  Future<void> changePassword(String newPassword) async {
    await _client.auth.updateUser(UserAttributes(password: newPassword));
  }

  Future<void> signOut() => _client.auth.signOut();
}
