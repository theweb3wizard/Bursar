import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyPayment } from 'bursar-sdk';
import { matchReceipt } from '../src/receipt.js';
import { merchant, token, price, txHash, syntheticReceipt } from '../examples/fixture.js';

const invoiceId = '0x' + 'fa'.repeat(32);
const terms = { merchant, token, invoiceId, minAmount: price };
const receipt = syntheticReceipt(invoiceId);
const [log] = receipt.logs;
const other = '0x' + '88'.repeat(20);

test('exact price returns the transferred bigint', () => {
  assert.equal(matchReceipt(receipt, terms), price);
});

test('overpayment returns the full amount, including beyond safe JS integers', () => {
  const value = 2n ** 80n + 1n;
  const large = syntheticReceipt(invoiceId, { value });
  assert.equal(matchReceipt(large, { ...terms, minAmount: value - 1n }), value);
  assert.equal(matchReceipt(large, { ...terms, minAmount: value + 1n }), null);
});

test('hex comparisons ignore letter case', () => {
  const upper = (s) => '0x' + s.slice(2).toUpperCase();
  assert.equal(matchReceipt(receipt, {
    ...terms, merchant: upper(merchant), token: upper(token), invoiceId: upper(invoiceId),
  }), price);
});

const unrelated = { ...log, topics: [txHash, ...log.topics.slice(1)] };
for (const [reason, candidate] of [
  ['no receipt', null],
  ['reverted transaction', { ...receipt, status: 'reverted' }],
  ['empty logs', { ...receipt, logs: [] }],
  ['unrelated event', { ...receipt, logs: [unrelated] }],
  ['wrong merchant', syntheticReceipt(invoiceId, { to: other })],
  ['wrong token', syntheticReceipt(invoiceId, { address: other })],
  ['wrong memo', syntheticReceipt('0x' + 'bb'.repeat(32))],
  ['one base unit short', syntheticReceipt(invoiceId, { value: price - 1n })],
]) {
  test(`rejects ${reason}`, () => {
    assert.equal(matchReceipt(candidate, terms), null);
  });
}

test('all checks must pass on one log, even with multiple transfers', () => {
  const short = syntheticReceipt(invoiceId, { value: price - 1n });
  const elsewhere = syntheticReceipt(invoiceId, { to: other });
  const logs = [unrelated, ...short.logs, ...elsewhere.logs];
  assert.equal(matchReceipt({ ...receipt, logs }, terms), null);
  assert.equal(matchReceipt({ ...receipt, logs: [...logs, log] }, terms), price);
});

test('merchant is required before any lookup', async (t) => {
  const lookup = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected lookup'));
  const missing = { ...terms, merchant: undefined };
  assert.throws(() => matchReceipt(receipt, missing), /merchant .*required/);
  await assert.rejects(verifyPayment({ ...missing, txHash }), /merchant .*required/);
  assert.equal(lookup.mock.callCount(), 0);
});

test('public verifier looks up the hash and enforces invoice terms with a stubbed transport', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const { id, method, params } = JSON.parse(init.body);
    requests.push({ method, params });
    return Response.json({ jsonrpc: '2.0', id, result: { ...receipt, status: '0x1' } });
  });
  assert.equal(await verifyPayment({ ...terms, txHash }), price);
  assert.equal(await verifyPayment({ ...terms, txHash, merchant: other }), null);
  assert.equal(await verifyPayment({ ...terms, txHash, minAmount: price + 1n }), null);
  assert.deepEqual(requests, Array(3).fill({ method: 'eth_getTransactionReceipt', params: [txHash] }));
});
