import { x402Client } from '@x402/core/client'
import { x402ResourceServer } from '@x402/core/server'
import {
  encodePaymentRequiredHeader,
  decodePaymentRequiredHeader,
  encodePaymentSignatureHeader,
} from '@x402/core/http'
import { paymentIdentifierResourceServerExtension } from '@x402/extensions/payment-identifier'
import { ExactEvmScheme as Pay } from '@x402/evm/exact/client'
import { ExactEvmScheme as Accept } from '@x402/evm/exact/server'
import { ExactEvmScheme as Verify } from '@x402/evm/exact/facilitator'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bindIdentifier,
  identifierRequirement,
  inspectAuthorization,
} from '../x402.js'

test('x402 v2 exact EVM with payment identifier in controlled environment', async () => {
  const account = privateKeyToAccount(generatePrivateKey())
  const asset = '0x' + '12'.repeat(20),
    payTo = '0x' + '34'.repeat(20)
  const network = 'eip155:31337',
    scheme = 'exact'
  const url = 'http://127.0.0.1/report'
  const verifier = new Verify({
    getCode: async ({ address }) =>
      address.toLowerCase() === asset ? '0x6000' : '0x',
    readContract: async () => true,
    getAddresses: () => [payTo],
  })
  const resource = new x402ResourceServer({
    getSupported: async () => ({
      kinds: [{ x402Version: 2, scheme, network }],
      extensions: [],
      signers: {},
    }),
    verify: (payload, requirements) => verifier.verify(payload, requirements),
    settle: async () => assert.fail('No settlement permitted'),
  })
  resource.register(network, new Accept())
  resource.registerExtension(paymentIdentifierResourceServerExtension)
  await resource.initialize()
  const requirements = await resource.buildPaymentRequirements({
    network,
    scheme,
    payTo,
    price: {
      amount: '10000',
      asset,
      extra: { name: 'Bursar Test', version: '1' },
    },
  })
  const request = await resource.createPaymentRequiredResponse(
    requirements,
    { url },
    undefined,
    identifierRequirement(),
  )
  const client = new x402Client().register(network, new Pay(account))
  client.setSpendControls({
    allowedAssets: [{ network, asset, maxAmountPerPayment: '10000' }],
  })
  const key = randomUUID()
  const payload = bindIdentifier(
    await client.createPaymentPayload(
      decodePaymentRequiredHeader(encodePaymentRequiredHeader(request)),
    ),
    key,
  )
  const expected = {
    key,
    payer: account.address,
    url,
    requirements: requirements[0],
  }
  const inspect = (p, e = expected) =>
    inspectAuthorization(resource, encodePaymentSignatureHeader(p), e)
  const results = await Promise.all([inspect(payload), inspect(payload)])
  for (const r of results)
    assert.deepEqual(r, { key, state: 'authorization_only' })
  await assert.rejects(inspect(payload, { ...expected, key: randomUUID() }))
  await assert.rejects(inspect(payload, { ...expected, payer: payTo }))
  await assert.rejects(
    inspect(payload, { ...expected, url: url + '/elsewhere' }),
  )
  await assert.rejects(inspect({ ...payload, extensions: {} }))
  const stale = structuredClone(payload)
  stale.payload.authorization.validBefore = '1'
  await assert.rejects(inspect(stale))
  const invalid = structuredClone(payload)
  invalid.payload.signature = '0x' + '00'.repeat(65)
  await assert.rejects(inspect(invalid))
})
