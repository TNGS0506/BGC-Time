import 'dart:convert';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

/// Represents a queued attendance event stored offline until network returns.
class QueuedAttendanceAction {
  const QueuedAttendanceAction({
    required this.clientUuid,
    required this.actionType, // 'clock_in' | 'clock_out'
    required this.payloadJson,
    required this.createdAtUtc,
    this.retryCount = 0,
    this.lastError,
    this.status = 'pending', // 'pending' | 'synced' | 'failed'
  });

  final String clientUuid;
  final String actionType;
  final String payloadJson;
  final String createdAtUtc;
  final int retryCount;
  final String? lastError;
  final String status;

  Map<String, dynamic> get payload =>
      jsonDecode(payloadJson) as Map<String, dynamic>;

  Map<String, Object?> toMap() => {
        'client_uuid': clientUuid,
        'action_type': actionType,
        'payload_json': payloadJson,
        'created_at_utc': createdAtUtc,
        'retry_count': retryCount,
        'last_error': lastError,
        'status': status,
      };

  factory QueuedAttendanceAction.fromMap(Map<String, Object?> map) =>
      QueuedAttendanceAction(
        clientUuid: map['client_uuid']! as String,
        actionType: map['action_type']! as String,
        payloadJson: map['payload_json']! as String,
        createdAtUtc: map['created_at_utc']! as String,
        retryCount: (map['retry_count'] as int?) ?? 0,
        lastError: map['last_error'] as String?,
        status: (map['status'] as String?) ?? 'pending',
      );
}

/// Abstract queue store so offline sync logic is fully unit-testable in pure Dart.
abstract class OfflineQueueStore {
  Future<void> upsert(QueuedAttendanceAction action);
  Future<List<QueuedAttendanceAction>> getPending();
  Future<void> markSynced(String clientUuid);
  Future<void> recordFailure(String clientUuid, String error);
  Future<int> pendingCount();
}

/// In-memory store used in unit tests.
class InMemoryOfflineQueueStore implements OfflineQueueStore {
  final Map<String, QueuedAttendanceAction> _items = {};

  @override
  Future<void> upsert(QueuedAttendanceAction action) async {
    // Idempotent deduplication by clientUuid
    _items.putIfAbsent(action.clientUuid, () => action);
  }

  @override
  Future<List<QueuedAttendanceAction>> getPending() async {
    final list = _items.values.where((e) => e.status == 'pending').toList()
      ..sort((a, b) => a.createdAtUtc.compareTo(b.createdAtUtc));
    return list;
  }

  @override
  Future<void> markSynced(String clientUuid) async {
    final existing = _items[clientUuid];
    if (existing != null) {
      _items[clientUuid] = QueuedAttendanceAction(
        clientUuid: existing.clientUuid,
        actionType: existing.actionType,
        payloadJson: existing.payloadJson,
        createdAtUtc: existing.createdAtUtc,
        retryCount: existing.retryCount,
        status: 'synced',
      );
    }
  }

  @override
  Future<void> recordFailure(String clientUuid, String error) async {
    final existing = _items[clientUuid];
    if (existing != null) {
      final nextRetry = existing.retryCount + 1;
      _items[clientUuid] = QueuedAttendanceAction(
        clientUuid: existing.clientUuid,
        actionType: existing.actionType,
        payloadJson: existing.payloadJson,
        createdAtUtc: existing.createdAtUtc,
        retryCount: nextRetry,
        lastError: error,
        status: nextRetry >= 5 ? 'failed' : 'pending',
      );
    }
  }

  @override
  Future<int> pendingCount() async {
    return _items.values.where((e) => e.status == 'pending').length;
  }
}

/// SQLite-backed queue store for production Android & iOS builds.
class SqfliteOfflineQueueStore implements OfflineQueueStore {
  Database? _db;

  Future<Database> _database() async {
    if (_db != null) return _db!;
    final dbPath = p.join(await getDatabasesPath(), 'timely_offline_queue.db');
    _db = await openDatabase(
      dbPath,
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE offline_queue (
            client_uuid TEXT PRIMARY KEY,
            action_type TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            created_at_utc TEXT NOT NULL,
            retry_count INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            status TEXT NOT NULL DEFAULT 'pending'
          )
        ''');
      },
    );
    return _db!;
  }

  @override
  Future<void> upsert(QueuedAttendanceAction action) async {
    final db = await _database();
    await db.insert(
      'offline_queue',
      action.toMap(),
      conflictAlgorithm: ConflictAlgorithm.ignore,
    );
  }

  @override
  Future<List<QueuedAttendanceAction>> getPending() async {
    final db = await _database();
    final rows = await db.query(
      'offline_queue',
      where: 'status = ?',
      whereArgs: ['pending'],
      orderBy: 'created_at_utc ASC',
    );
    return rows.map(QueuedAttendanceAction.fromMap).toList();
  }

  @override
  Future<void> markSynced(String clientUuid) async {
    final db = await _database();
    await db.update(
      'offline_queue',
      {'status': 'synced', 'last_error': null},
      where: 'client_uuid = ?',
      whereArgs: [clientUuid],
    );
  }

  @override
  Future<void> recordFailure(String clientUuid, String error) async {
    final db = await _database();
    final rows = await db.query(
      'offline_queue',
      where: 'client_uuid = ?',
      whereArgs: [clientUuid],
    );
    if (rows.isEmpty) return;
    final nextRetry = ((rows.first['retry_count'] as int?) ?? 0) + 1;
    await db.update(
      'offline_queue',
      {
        'retry_count': nextRetry,
        'last_error': error,
        'status': nextRetry >= 5 ? 'failed' : 'pending',
      },
      where: 'client_uuid = ?',
      whereArgs: [clientUuid],
    );
  }

  @override
  Future<int> pendingCount() async {
    final db = await _database();
    final result = await db.rawQuery(
      "SELECT COUNT(*) AS cnt FROM offline_queue WHERE status = 'pending'",
    );
    return (result.first['cnt'] as int?) ?? 0;
  }
}

/// Sync runner handling deduplication, FIFO ordering, and safe duplicate errors.
typedef SyncUploader = Future<void> Function(QueuedAttendanceAction action);

class OfflineSyncRunner {
  OfflineSyncRunner({
    required this.store,
    required this.uploader,
  });

  final OfflineQueueStore store;
  final SyncUploader uploader;

  Future<int> flush() async {
    final pending = await store.getPending();
    var synced = 0;
    for (final action in pending) {
      try {
        await uploader(action);
        await store.markSynced(action.clientUuid);
        synced++;
      } catch (e) {
        final msg = e.toString().toLowerCase();
        // Postgres unique violation (23505) on client_uuid means already synced safely
        if (msg.contains('23505') || msg.contains('duplicate key')) {
          await store.markSynced(action.clientUuid);
          synced++;
        } else {
          await store.recordFailure(action.clientUuid, e.toString());
        }
      }
    }
    return synced;
  }
}
