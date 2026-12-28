import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import solc from 'solc'
import { createWalletClient, http, publicActions } from 'viem'
import { foundry } from 'viem/chains'
import { toFacilitatorEvmSigner } from '@x402/evm'
import { x402Client } from '@x402/core/client'
import { x402ResourceServer } from '@x402/core/server'
import { encodePaymentSignatureHeader } from '@x402/core/http'
import { paymentIdentifierResourceServerExtension } from '@x402/extensions/payment-identifier'
import { ExactEvmScheme as Pay } from '@x402/evm/exact/client'
import { ExactEvmScheme as Accept } from '@x402/evm/exact/server'
import { ExactEvmScheme as Facilitator } from '@x402/evm/exact/facilitator'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import {
  bindIdentifier,
  identifierRequirement,
  inspectAuthorization,
} from '../x402.js'

const compiled = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: {
        'Fixture.sol': { content: readFileSync('Fixture.sol', 'utf8') },
      },
      settings: {
        evmVersion: 'cancun',
        viaIR: true,
        optimizer: { enabled: true },
        outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
      },
    }),
    {
      import: (name) => ({
        contents: readFileSync('node_modules/' + name, 'utf8'),
      }),
    },
  ),
)
assert.ok(compiled.contracts, compiled.errors?.[0]?.formattedMessage)
const { abi, evm } = compiled.contracts['Fixture.sol'].Fixture
const node = spawn(
  './node_modules/@foundry-rs/anvil-linux-amd64/bin/anvil',
  [
    '--host',
    '127.0.0.1',
    '--port',
    '0',
    '--accounts',
    '0',
    '--chain-id',
    '31337',
  ],
  { stdio: ['ignore', 'pipe', 'ignore'] },
)
const timeout = setTimeout(() => node.kill(), 30000)
let stage = 'boot'
try {
  let endpoint
  for await (const line of createInterface({ input: node.stdout })) {
    const address = line.match(/Listening on (127\.0\.0\.1:\d+)/)
    if (address) {
      endpoint = 'http://' + address[1]
      break
    }
  }
  assert.ok(endpoint)
  const wallet = () => privateKeyToAccount(generatePrivateKey())
  const account = wallet(),
    buyer = wallet(),
    payTo = wallet().address
  const chain = createWalletClient({
    account,
    chain: foundry,
    transport: http(endpoint, { retryCount: 0 }),
  }).extend(publicActions)
  assert.equal(await chain.getChainId(), 31337)
  await chain.request({
    method: 'anvil_setBalance',
    params: [account.address, '0x8ac7230489e80000'],
  })
  stage = 'deploy'
  const hash = await chain.deployContract({
    abi,
    bytecode: '0x' + evm.bytecode.object,
    args: [buyer.address],
  })
  const { contractAddress: asset } = await chain.waitForTransactionReceipt({
    hash,
  })
  const balance = (owner) =>
    chain.readContract({
      address: asset,
      abi,
      functionName: 'balanceOf',
      args: [owner],
    })
  const network = 'eip155:31337',
    scheme = 'exact'
  const facilitator = new Facilitator(
    toFacilitatorEvmSigner({ ...chain, address: account.address }),
  )
  const server = new x402ResourceServer({
    getSupported: async () => ({
      kinds: [{ x402Version: 2, scheme, network }],
      extensions: [],
      signers: {},
    }),
    verify: (p, r) => facilitator.verify(p, r),
    settle: (p, r) => facilitator.settle(p, r),
  })
  server.register(network, new Accept())
  server.registerExtension(paymentIdentifierResourceServerExtension)
  await server.initialize()
  const [requirements] = await server.buildPaymentRequirements({
    network,
    scheme,
    payTo,
    price: {
      amount: '10000',
      asset,
      extra: { name: 'Bursar Test', version: '1' },
    },
  })
  const key = randomUUID(),
    url = 'http://127.0.0.1/report'
  const request = await server.createPaymentRequiredResponse(
    [requirements],
    { url },
    undefined,
    identifierRequirement(),
  )
  const client = new x402Client().register(network, new Pay(buyer))
  client.setSpendControls({
    allowedAssets: [{ network, asset, maxAmountPerPayment: '10000' }],
  })
  const payload = bindIdentifier(
    await client.createPaymentPayload(request),
    key,
  )
  stage = 'authorization'
  const checked = await inspectAuthorization(
    server,
    encodePaymentSignatureHeader(payload),
    { key, payer: buyer.address, requirements, url },
  )
  assert.equal(checked.state, 'authorization_only')
  assert.equal(await balance(payTo), 0n)
  stage = 'settle'
  const settled = await server.settlePayment(
    payload,
    requirements,
    identifierRequirement(),
  )
  assert.equal(settled.success, true)
  const receipt = await chain.getTransactionReceipt({
    hash: settled.transaction,
  })
  assert.equal(receipt.status, 'success')
  assert.equal(await balance(payTo), 10000n)
  assert.equal(await balance(buyer.address), 90000n)
  stage = 'replay'
  const replay = await server.verifyPayment(
    payload,
    requirements,
    identifierRequirement(),
  )
  assert.equal(replay.isValid, false)
  assert.equal(await balance(payTo), 10000n)
  console.log(
    'Local Anvil 31337: verified, settled 10000 fixture units, replay rejected, recipient balance 10000.',
  )
} catch (e) {
  console.error(
    'Local fixture failed',
    stage,
    e.name,
    e.code ?? '',
    e.cause?.name ?? '',
  )
  process.exitCode = 1
} finally {
  clearTimeout(timeout)
  if (node.exitCode === null && node.signalCode === null) {
    const stopped = once(node, 'exit')
    node.kill()
    await stopped
  }
}
