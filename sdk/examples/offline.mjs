import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { billEndpoint } from 'bursar-sdk';
import { matchReceipt } from '../src/receipt.js';
import { merchant, token, price, txHash, syntheticReceipt } from './fixture.js';

// Only the demo substitutes a local receipt lookup for the chain.
const receipts = new Map();
const paywall = billEndpoint({
  merchant, token, price,
  verifyPayment: (invoiceId, hash) =>
    matchReceipt(receipts.get(hash), { token, merchant, invoiceId, minAmount: price }),
  onPaid: async (invoice) => ({ id: invoice.id, status: invoice.status }),
});

const server = createServer((req, res) => {
  const response = {
    status(code) { res.statusCode = code; return this; },
    json(data) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(data));
    },
  };
  paywall(req, response, () => response.json(req.bursarData));
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  console.log('Synthetic receipts only. Local HTTP, no chain activity.');
  const url = `http://127.0.0.1:${server.address().port}/api/price`;
  const challenge = await fetch(url);
  assert.equal(challenge.status, 402);
  const { memo, payTo, currency, price: amount } = await challenge.json();
  assert.equal(payTo, merchant);
  assert.equal(currency, token);
  assert.equal(amount, String(price));
  const invoice = paywall.invoices.get(memo);
  assert.equal(invoice.status, 'open');
  console.log(`402 | ${amount} base units | open | memo ${memo}`);

  const retry = (hash) => fetch(url, {
    headers: { 'X-Bursar-Invoice': memo, 'X-Bursar-Receipt': hash },
  });
  const wrongHash = '0x' + '22'.repeat(32);
  receipts.set(wrongHash, syntheticReceipt(memo, { to: '0x' + '99'.repeat(20) }));
  const rejected = await retry(wrongHash);
  assert.equal(rejected.status, 402);
  assert.equal((await rejected.json()).invoice, memo);
  assert.equal(invoice.status, 'open');
  console.log('402 | wrong merchant | still open');

  receipts.set(txHash, syntheticReceipt(memo));
  for (const label of ['matching receipt', 'same receipt again']) {
    const response = await retry(txHash);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id: memo, status: 'paid' });
    assert.equal(invoice.receipt, txHash);
    assert.equal(paywall.invoices.map.size, 1);
    console.log(`200 | ${label} | 1 paid invoice`);
  }
} finally {
  server.close();
}
