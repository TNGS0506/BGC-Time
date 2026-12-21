class UserProfile {
  const UserProfile({
    required this.id,
    required this.orgId,
    required this.fullName,
    required this.role,
    this.employeeCode,
    this.email,
    this.phone,
    this.position,
    this.departmentId,
    this.defaultShiftId,
    this.baseSalary = 0,
    this.allowances = 0,
    this.remoteAllowed = false,
    this.annualLeaveBalance = 15,
    this.isActive = true,
    this.locale = 'mn',
  });

  final String id;
  final String orgId;
  final String fullName;
  final String role; // employee | manager | hr | admin
  final String? employeeCode;
  final String? email;
  final String? phone;
  final String? position;
  final String? departmentId;
  final String? defaultShiftId;
  final double baseSalary;
  final double allowances;
  final bool remoteAllowed;
  final double annualLeaveBalance;
  final bool isActive;
  final String locale;

  bool get isAdmin => role == 'admin' || role == 'hr' || role == 'manager';

  factory UserProfile.fromJson(Map<String, dynamic> json) => UserProfile(
        id: json['id'] as String,
        orgId: json['org_id'] as String,
        fullName: (json['full_name'] as String?) ?? '',
        role: (json['role'] as String?) ?? 'employee',
        employeeCode: json['employee_code'] as String?,
        email: json['email'] as String?,
        phone: json['phone'] as String?,
        position: json['position'] as String?,
        departmentId: json['department_id'] as String?,
        defaultShiftId: json['default_shift_id'] as String?,
        baseSalary: (json['base_salary'] as num?)?.toDouble() ?? 0,
        allowances: (json['allowances'] as num?)?.toDouble() ?? 0,
        remoteAllowed: (json['remote_allowed'] as bool?) ?? false,
        annualLeaveBalance:
            (json['annual_leave_balance'] as num?)?.toDouble() ?? 15,
        isActive: (json['is_active'] as bool?) ?? true,
        locale: (json['locale'] as String?) ?? 'mn',
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'org_id': orgId,
        'full_name': fullName,
        'role': role,
        'employee_code': employeeCode,
        'email': email,
        'phone': phone,
        'position': position,
        'department_id': departmentId,
        'default_shift_id': defaultShiftId,
        'base_salary': baseSalary,
        'allowances': allowances,
        'remote_allowed': remoteAllowed,
        'annual_leave_balance': annualLeaveBalance,
        'is_active': isActive,
        'locale': locale,
      };
}
