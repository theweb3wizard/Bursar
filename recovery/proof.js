import assert from 'node:assert/strict'
import { observe, token } from './tempo.js'
// Historical registry terms from Bursar PR 7. Self-transfer, no new payment.
const merchant = '0xc7dc24fca0b55721b8a2b6543702be289aa2f261'
const terms = {
  chain: 42431,
  token,
  payer: merchant,
  payee: merchant,
  amount: '10000',
  memo: '0xcc3e6a1f723f49cbf64d65cf41d7a068b0407f500a34721a336c05dcf8b15f1f',
}
const tx = '0x86368b96d401c912e575ad55edab28040d5a67f6f77ad19422f187332142bd68'
const exact = await observe(terms, tx)
const changed = await observe({ ...terms, amount: '10001' }, tx)
assert.equal(exact, 'matched')
assert.equal(changed, 'mismatch')
console.log({ exact, changed })
