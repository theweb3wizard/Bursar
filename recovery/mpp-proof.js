// Recheck the public evidence only. No wallet and no request to a merchant.
import assert from 'node:assert/strict'
import { createPublicClient, http, toEventSelector } from 'viem'
import { Attribution } from 'mppx/tempo'
import { token } from './tempo.js'
const rpc = createPublicClient({
  transport: http('https://rpc.moderato.tempo.xyz'),
})
assert.equal(await rpc.getChainId(), 42431)
const hash =
  '0xb20f0870f918ac5c618d12a085bfd5b0eabd15e103458033db54fb9b6f8dd070'
const receipt = await rpc.getTransactionReceipt({ hash })
assert.equal(receipt.status, 'success')
assert.equal(receipt.transactionHash, hash)
assert.equal(receipt.blockNumber, 51269032n)
const signature = toEventSelector(
  'TransferWithMemo(address,address,uint256,bytes32)',
)
const events = receipt.logs.filter(
  (l) =>
    !l.removed &&
    l.address.toLowerCase() === token &&
    l.topics[0] === signature &&
    l.topics.length === 4 &&
    Attribution.verifyServer(l.topics[3], 'demo.local') &&
    BigInt(l.data) === 10000n,
)
assert.equal(events.length, 1)
assert.notEqual(events[0].topics[1], events[0].topics[2])
console.log(
  'Moderato 51269032: one matching 10000-unit transfer with MPP realm attribution. Delivery evidence is separate.',
)
