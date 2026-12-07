import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wholeNumber, allowedPushEndpoint, periodBounds } from '../lib/validation';
test('bottle counts reject fractions, negatives, exponents, empty and unsafe quantities', () => {
  for (const value of ['', '-1', '0', '1.5', '1e3', '+3', 'NaN', '1000001'])
    assert.throws(() => wholeNumber(value));
  assert.equal(wholeNumber('50'), 50);
  assert.equal(wholeNumber('0', true), 0);
});
test('push endpoints cannot target private networks, credentials or arbitrary hosts', () => {
  for (const url of [
    'http://fcm.googleapis.com/x',
    'https://localhost/push',
    'https://127.0.0.1/',
    'https://evil.com/push',
    'https://fcm.googleapis.com.evil.com/x',
    'https://a:b@fcm.googleapis.com/x',
    'https://fcm.googleapis.com:8443/x',
  ])
    assert.equal(allowedPushEndpoint(url), false, url);
  for (const url of [
    'https://fcm.googleapis.com/fcm/send/a',
    'https://web.push.apple.com/Q123',
    'https://updates.push.services.mozilla.com/wpush/v2/a',
  ])
    assert.equal(allowedPushEndpoint(url), true, url);
});
test('date ranges use an exclusive end including the selected final day', () => {
  const p = periodBounds('2026-12-07', '2026-12-07');
  assert.ok(new Date(p.end) > new Date(p.start));
  assert.throws(() => periodBounds('2026-12-09', '2026-12-07'));
});
