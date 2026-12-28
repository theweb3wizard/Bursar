// Explicit opt-in demonstration only. No persistent key, configurable URL or public wallet.
import { DatabaseSync } from 'node:sqlite'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { Mppx as Server, tempo as seller } from 'mppx/server'
import { Mppx as Client, tempo as buyer } from 'mppx/client'
import { Challenge, Store } from 'mppx'
import { createPublicClient, http, erc20Abi } from 'viem'
import { tempoModerato } from 'viem/tempo/chains'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { fixture, start, terms } from './demo.js'
import { fulfill, recover } from './client.js'
import { reference, token, matches } from './tempo.js'

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const rpcUrl = 'https://rpc.moderato.tempo.xyz'
const rpc = createPublicClient({
  chain: tempoModerato,
  transport: http(rpcUrl, { retryCount: 0, timeout: 15000 }),
})
const balance = (address) =>
  rpc.readContract({
    address: token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [address],
  })
const realm = 'demo.local'
const authority = randomBytes(32).toString('hex')
const account = privateKeyToAccount(generatePrivateKey())
const payer = account.address.toLowerCase()
const payee = privateKeyToAccount(generatePrivateKey()).address.toLowerCase()
const settings = fixture()
Object.assign(settings.policies[settings.tokens[0].tenant], { payer, payee })
const dir = mkdtempSync(join(tmpdir(), 'bursar-mpp-'))
const secretKey = randomBytes(32).toString('hex')
let replayDb, charge
function restartProcessor() {
  replayDb?.close()
  replayDb = new DatabaseSync(join(dir, 'mpp.sqlite'))
  const processor = Server.create({
    realm,
    secretKey,
    methods: [
      seller.charge({
        testnet: true,
        currencies: [token],
        recipient: payee,
        rpcUrl,
        supportedModes: ['push'],
        store: Store.sqlite(replayDb),
      }),
    ],
  })
  charge = processor.charge({ amount: '0.01' })
}
const agent = Client.create({
  polyfill: false,
  methods: [
    buyer.charge({
      account,
      currencies: [token],
      maxAtomicAmount: '10000',
      mode: 'push',
      rpcUrl,
      feeToken: token,
      autoSwap: false,
    }),
  ],
})

let stage = 'setup',
  session,
  id,
  url,
  tx,
  challenge,
  executions = 0,
  dropped = false
const db = join(dir, 'db')
const load = (_, key) => readFileSync(join(dir, key))
const task = 'summarize:17,31,42'
const requestDigest = sha(task)
async function handler(req, res) {
  if (
    req.method !== 'GET' ||
    req.url !== '/report' ||
    req.headers['x-demo'] !== authority
  ) {
    res.writeHead(403).end()
    return
  }
  const headers = req.headers.authorization
    ? { authorization: req.headers.authorization }
    : {}
  const auth = await charge(new Request(url, { headers }))
  if (auth.status === 402) {
    res
      .writeHead(402, {
        'WWW-Authenticate': auth.challenge.headers.get('WWW-Authenticate'),
      })
      .end()
    return
  }
  const response = auth.withReceipt(new Response(''))
  const encoded = response.headers.get('Payment-Receipt')
  const hash = reference(encoded)
  if (tx) assert.equal(hash, tx)
  tx = hash
  const [merchant, worker] = session.clients
  stage = 'reconcile'
  const current = await merchant.observe(id, encoded)
  if (current.state === 'paid') {
    await fulfill(
      worker,
      id,
      (order) => {
        assert.equal(order.requestDigest, requestDigest)
        executions++
        const numbers = task.split(':')[1].split(',').map(Number)
        return Buffer.from(
          JSON.stringify({
            count: numbers.length,
            mean: numbers.reduce((a, b) => a + b) / numbers.length,
          }),
        )
      },
      (_, bytes) => {
        const key = randomUUID()
        writeFileSync(join(dir, key), bytes, { flag: 'wx', flush: true })
        return key
      },
    )
  }
  const bytes = await recover(merchant, id, load)
  if (!dropped) {
    dropped = true
    res.destroy()
    return
  }
  res.writeHead(200, { 'Payment-Receipt': encoded }).end(bytes)
}
const server = createServer((req, res) =>
  handler(req, res).catch((e) => {
    console.error(
      'Handler stopped',
      stage,
      e.name,
      e.message?.match(/^Bursar HTTP [0-9]+$/)?.[0] || '',
    )
    res.writeHead(500).end()
  }),
)
async function run() {
  restartProcessor()
  session = await start(settings, db)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  url = 'http://127.0.0.1:' + server.address().port + '/report'
  const call = (authorization) =>
    fetch(url, {
      redirect: 'error',
      headers: {
        'x-demo': authority,
        ...(authorization ? { authorization } : {}),
      },
    })
  const initial = await call()
  assert.equal(initial.status, 402)
  const c = Challenge.fromResponse(initial)
  challenge = c.id
  assert.equal(c.realm, realm)
  assert.equal(c.intent, 'charge')
  assert.equal(c.method, 'tempo')
  assert.deepEqual(c.request, {
    currency: token,
    amount: '10000',
    recipient: payee,
    methodDetails: { chainId: 42431, supportedModes: ['push'] },
  })
  const purchase = await session.clients[0].open({
    ...terms,
    payer,
    payee,
    challenge,
    requestDigest,
  })
  assert.equal(purchase.state, 'allowed')
  id = purchase.id
  console.log('Verified local MPP 402, fixed testnet terms and policy.')
  if (process.argv[2] !== '--testnet') return
  stage = 'network'
  assert.equal(await rpc.getChainId(), 42431)
  stage = 'test faucet'
  await rpc.request({ method: 'tempo_fundAddress', params: [payer] })
  for (let i = 0; i < 12 && (await balance(payer)) < 10000n; i++)
    await new Promise((r) => setTimeout(r, 1000))
  const initialPayer = await balance(payer),
    initialMerchant = await balance(payee)
  assert.ok(initialPayer >= 10000n)
  stage = 'single push'
  const credential = await agent.createCredential(initial)
  stage = 'verified request'
  try {
    await call(credential)
  } catch (e) {
    assert.ok(dropped && e instanceof TypeError)
  }
  assert.ok(dropped)
  const first = await session.clients[0].get(id)
  assert.equal(first.state, 'ready')
  const beforeRetry = await balance(payer)
  await session.close()
  restartProcessor()
  session = await start(settings, db)
  stage = 'MPP receipt recovery'
  const retries = await Promise.all([call(credential), call(credential)])
  const ok = retries.find((r) => r.status === 200)
  const stored = await recover(session.clients[0], id, load)
  assert.equal(sha(stored), first.digest)
  assert.deepEqual(JSON.parse(stored), { count: 3, mean: 30 })
  if (ok) assert.equal(sha(Buffer.from(await ok.arrayBuffer())), first.digest)
  assert.equal(executions, 1)
  assert.equal(await balance(payer), beforeRetry)
  assert.equal((await balance(payee)) - initialMerchant, 10000n)
  const receipt = await rpc.getTransactionReceipt({ hash: tx })
  assert.ok(matches(receipt, { ...first.order, realm }, tx))
  console.log(
    JSON.stringify({
      tx,
      block: String(receipt.blockNumber),
      merchantCredit: '10000',
      payerDebitIncludingFee: String(initialPayer - beforeRetry),
      retryDebit: '0',
      executions,
      dropped,
      retries: retries.map((r) => r.status),
      digest: first.digest,
    }),
  )
  assert.ok(ok)
  assert.deepEqual(retries.map((r) => r.status).sort(), [200, 402])
}
try {
  await run()
} catch (e) {
  console.error(
    'Stopped without automatic repayment:',
    stage,
    e.name,
    e.code ?? '',
    e.cause?.name ?? '',
    e.cause?.code ?? '',
  )
  process.exitCode = 1
} finally {
  if (server.listening) await new Promise((resolve) => server.close(resolve))
  replayDb?.close()
  await session?.close()
  rmSync(dir, { recursive: true, force: true })
}
