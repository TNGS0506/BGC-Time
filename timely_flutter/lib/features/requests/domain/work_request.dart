class WorkRequest {
  const WorkRequest({
    required this.id,
    required this.orgId,
    required this.userId,
    required this.type,
    required this.status,
    required this.startDate,
    required this.endDate,
    required this.reason,
    this.approverComment,
    this.employeeName,
    this.createdAt,
  });

  final String id;
  final String orgId;
  final String userId;
  final String type;
  final String status;
  final String startDate;
  final String endDate;
  final String reason;
  final String? approverComment;
  final String? employeeName;
  final DateTime? createdAt;

  factory WorkRequest.fromJson(Map<String, dynamic> json) => WorkRequest(
        id: json['id'] as String,
        orgId: json['org_id'] as String,
        userId: json['user_id'] as String,
        type: json['type'] as String,
        status: json['status'] as String,
        startDate: json['start_date'] as String,
        endDate: json['end_date'] as String,
        reason: (json['reason'] as String?) ?? '',
        approverComment: json['approver_comment'] as String?,
        employeeName: json['profiles'] is Map
            ? (json['profiles']['full_name'] as String?)
            : null,
        createdAt: json['created_at'] == null
            ? null
            : DateTime.parse(json['created_at'] as String),
      );
}
