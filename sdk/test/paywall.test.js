import assert from 'node:assert/strict';
import test from 'node:test';
import { billEndpoint } from 'bursar-sdk';
import { matchReceipt } from '../src/receipt.js';
import { merchant, token, price, txHash, syntheticReceipt } from '../examples/fixture.js';

function setup(onPaid) {
  const receipts = new Map();
  const paywall = billEndpoint({
    merchant, token, price, onPaid,
    verifyPayment: (invoiceId, hash) =>
      matchReceipt(receipts.get(hash), { token, merchant, invoiceId, minAmount: price }),
  });

  async function request(memo, hash) {
    const req = { headers: { 'x-bursar-invoice': memo, 'x-bursar-receipt': hash } };
    const res = {
      status(code) { this.code = code; return this; },
      json(body) { this.body = body; },
    };
    await paywall(req, res, () => res.status(200).json(req.bursarData));
    return res;
  }

  return { invoices: paywall.invoices, receipts, request };
}

test('one payment cannot settle a different open invoice', async () => {
  const { invoices, receipts, request } = setup();
  const challenge = await request();
  assert.equal(challenge.code, 402);
  const { memo } = challenge.body;
  const other = (await request()).body.memo;
  receipts.set(txHash, syntheticReceipt(memo));
  assert.equal((await request(memo, txHash)).code, 200);
  assert.equal((await request(other, txHash)).code, 402);
  assert.equal(invoices.get(other).status, 'open');
  assert.equal(invoices.get(memo).status, 'paid');
});

test('a second booking returns null and cannot replace the original receipt', async () => {
  const { invoices, request } = setup();
  const { memo } = (await request()).body;
  const first = invoices.markPaid(memo, txHash);
  assert.equal(first.receipt, txHash);
  const snapshot = { ...first };
  assert.equal(invoices.markPaid(memo, '0x' + '33'.repeat(32)), null);
  assert.deepEqual(invoices.get(memo), snapshot);
});

test('concurrent retries book one payment and preserve the first ledger entry', async (t) => {
  const { invoices, receipts, request } = setup();
  const { memo } = (await request()).body;
  receipts.set(txHash, syntheticReceipt(memo));
  const mark = t.mock.method(invoices, 'markPaid');
  const responses = await Promise.all([request(memo, txHash), request(memo, txHash)]);
  assert.deepEqual(responses.map(r => r.code), [200, 200]);
  assert.equal(mark.mock.calls.filter(call => call.result !== null).length, 1);
  const paid = { ...invoices.get(memo) };
  assert.equal(paid.status, 'paid');
  assert.equal(paid.receipt, txHash);
  assert.equal((await request(memo, txHash)).code, 200);
  assert.deepEqual([...invoices.map.values()], [paid]);
});

test('onPaid supplies data on each verified access, including reclaim', async (t) => {
  const onPaid = t.mock.fn(async invoice => ({ invoice: invoice.id }));
  const { receipts, request } = setup(onPaid);
  const { memo } = (await request()).body;
  receipts.set(txHash, syntheticReceipt(memo));
  for (let i = 0; i < 2; i++) {
    const response = await request(memo, txHash);
    assert.equal(response.code, 200);
    assert.deepEqual(response.body, { invoice: memo });
  }
  assert.equal((await request(memo, 'unknown')).code, 402);
  assert.equal(onPaid.mock.callCount(), 2);
});
