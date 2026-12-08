import assert from 'node:assert/strict';
import test from 'node:test';
import { pushPayload } from '../lib/push-payload';

test('out of stock push identifies the reporter and product', () => {
  assert.deepEqual(
    pushPayload(
      {
        id: 'notice-1',
        kind: 'stock',
        title: 'BPC-157 · 10 mg',
        body: 'Availability changed to Out of Stock',
        actor_id: 'employee-1',
      },
      'Alex Rivera',
    ),
    {
      title: 'BPC-157 · 10 mg · Out of Stock',
      body: 'Reported out of stock by Alex Rivera.',
      tag: 'notice-1',
      url: '/?tab=notifications',
    },
  );
});

test('other updates keep their private generic push', () => {
  const payload = pushPayload({
    id: 'notice-2',
    kind: 'announcement',
    title: 'Private note',
    body: 'Details',
    actor_id: 'employee-1',
  });
  assert.equal(payload.title, 'PepUp · Team update');
  assert.equal(payload.body, 'There’s a new update in your team inbox.');
});
