import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPin, makePinHash, pinName, validPin } from '../lib/pin';

test('first name and last initial are normalized for the account list', () => {
  assert.equal(pinName('  Ana ', 'm'), 'Ana M.');
  assert.throws(() => pinName('', 'M'));
  assert.throws(() => pinName('Ana', 'MM'));
});

test('PINs require four digits and are salted, peppered, and verified', () => {
  process.env.PUSH_DISPATCH_SECRET = 'test-dispatch-secret';
  for (const pin of ['123', '12345', '12a4', '']) assert.throws(() => validPin(pin));
  const first = makePinHash('1234');
  const second = makePinHash('1234');
  assert.notEqual(first.pin_hash, second.pin_hash);
  assert.equal(checkPin('1234', first.salt, first.pin_hash), true);
  assert.equal(checkPin('1235', first.salt, first.pin_hash), false);
  assert.equal(checkPin('1234', second.salt, first.pin_hash), false);
});
