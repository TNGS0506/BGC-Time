import 'package:flutter_test/flutter_test.dart';
import 'package:timely/core/services/offline_queue_service.dart';

void main() {
  group('OfflineSyncRunner', () {
    test('deduplicates repeated client_uuid entries safely', () async {
      final store = InMemoryOfflineQueueStore();
      const action = QueuedAttendanceAction(
        clientUuid: 'uuid-1',
        actionType: 'clock_in',
        payloadJson: '{"work_date":"2026-03-02"}',
        createdAtUtc: '2026-03-02T01:00:00Z',
      );
      await store.upsert(action);
      await store.upsert(action);
      expect(await store.pendingCount(), 1);
    });

    test('flushes pending queue in FIFO order and treats 23505 duplicates as synced', () async {
      final store = InMemoryOfflineQueueStore();
      final order = <String>[];

      await store.upsert(const QueuedAttendanceAction(
        clientUuid: 'uuid-2',
        actionType: 'clock_out',
        payloadJson: '{}',
        createdAtUtc: '2026-03-02T10:00:00Z',
      ));
      await store.upsert(const QueuedAttendanceAction(
        clientUuid: 'uuid-1',
        actionType: 'clock_in',
        payloadJson: '{}',
        createdAtUtc: '2026-03-02T01:00:00Z',
      ));

      final runner = OfflineSyncRunner(
        store: store,
        uploader: (action) async {
          order.add(action.clientUuid);
          if (action.clientUuid == 'uuid-1') {
            throw Exception('duplicate key value violates unique constraint 23505');
          }
        },
      );

      final synced = await runner.flush();
      expect(synced, 2);
      expect(order, ['uuid-1', 'uuid-2']);
      expect(await store.pendingCount(), 0);
    });
  });
}
