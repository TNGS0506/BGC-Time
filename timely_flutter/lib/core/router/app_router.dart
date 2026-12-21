import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../features/admin/presentation/admin_shell.dart';
import '../../features/attendance/presentation/clock_screen.dart';
import '../../features/attendance/presentation/history_screen.dart';
import '../../features/auth/data/auth_repository.dart';
import '../../features/auth/presentation/auth_screen.dart';
import '../../features/payroll/presentation/employee_payroll_screen.dart';
import '../../features/profile/presentation/profile_screen.dart';
import '../../features/requests/presentation/requests_screen.dart';
import '../../l10n/generated/app_localizations.dart';

final appRouterProvider = Provider<GoRouter>((ref) {
  final authState = ref.watch(authProfileProvider);

  return GoRouter(
    initialLocation: '/login',
    redirect: (context, state) {
      final profile = authState.valueOrNull;
      final loggingIn = state.matchedLocation == '/login';

      if (profile == null) {
        return loggingIn ? null : '/login';
      }

      if (loggingIn) {
        return profile.isAdmin ? '/admin' : '/employee/clock';
      }

      if (profile.isAdmin && state.matchedLocation.startsWith('/employee')) {
        return '/admin';
      }
      if (!profile.isAdmin && state.matchedLocation.startsWith('/admin')) {
        return '/employee/clock';
      }
      return null;
    },
    routes: [
      GoRoute(
        path: '/login',
        builder: (context, state) => const AuthScreen(),
      ),
      ShellRoute(
        builder: (context, state, child) => _EmployeeShell(child: child),
        routes: [
          GoRoute(
            path: '/employee/clock',
            builder: (context, state) => const ClockScreen(),
          ),
          GoRoute(
            path: '/employee/history',
            builder: (context, state) => const HistoryScreen(),
          ),
          GoRoute(
            path: '/employee/requests',
            builder: (context, state) => const RequestsScreen(),
          ),
          GoRoute(
            path: '/employee/payroll',
            builder: (context, state) => const EmployeePayrollScreen(),
          ),
          GoRoute(
            path: '/employee/profile',
            builder: (context, state) => const ProfileScreen(),
          ),
        ],
      ),
      GoRoute(
        path: '/admin',
        builder: (context, state) => const AdminShell(),
      ),
    ],
  );
});

class _EmployeeShell extends StatelessWidget {
  const _EmployeeShell({required this.child});
  final Widget child;

  int _indexForLocation(String location) {
    if (location.startsWith('/employee/history')) return 1;
    if (location.startsWith('/employee/requests')) return 2;
    if (location.startsWith('/employee/payroll')) return 3;
    if (location.startsWith('/employee/profile')) return 4;
    return 0;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final location = GoRouterState.of(context).matchedLocation;
    final currentIndex = _indexForLocation(location);

    return Scaffold(
      body: child,
      bottomNavigationBar: NavigationBar(
        selectedIndex: currentIndex,
        onDestinationSelected: (index) {
          const paths = [
            '/employee/clock',
            '/employee/history',
            '/employee/requests',
            '/employee/payroll',
            '/employee/profile',
          ];
          context.go(paths[index]);
        },
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.schedule_outlined),
            selectedIcon: const Icon(Icons.schedule),
            label: l10n.navClock,
          ),
          NavigationDestination(
            icon: const Icon(Icons.calendar_month_outlined),
            selectedIcon: const Icon(Icons.calendar_month),
            label: l10n.navHistory,
          ),
          NavigationDestination(
            icon: const Icon(Icons.assignment_outlined),
            selectedIcon: const Icon(Icons.assignment),
            label: l10n.navRequests,
          ),
          NavigationDestination(
            icon: const Icon(Icons.payments_outlined),
            selectedIcon: const Icon(Icons.payments),
            label: l10n.navPayroll,
          ),
          NavigationDestination(
            icon: const Icon(Icons.person_outline),
            selectedIcon: const Icon(Icons.person),
            label: l10n.navProfile,
          ),
        ],
      ),
    );
  }
}
