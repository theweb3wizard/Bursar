import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Receipt } from 'mppx'
import { Attribution } from 'mppx/tempo'
import { toEventSelector, padHex, toHex } from 'viem'
import { matches, reference, token } from '../tempo.js'
import { fixture, hex, start, terms, tx, run } from '../demo.js'
import { connect } from '../client.js'
import { Ledger } from '../ledger.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Worker } from 'node:worker_threads'

const memo = hex('22', 32)
const log = {
  address: token,
  data: toHex(10000n, { size: 32 }),
  topics: [
    toEventSelector('TransferWithMemo(address,address,uint256,bytes32)'),
    padHex(terms.payer),
    padHex(terms.payee),
    memo,
  ],
}
const receipt = { status: 'success', transactionHash: tx, logs: [log] }
const order = { ...terms, memo }
test('exact scoped receipt', () => assert.ok(matches(receipt, order, tx)))
for (const [key, value] of Object.entries({
  payer: hex('12'),
  payee: hex('34'),
  token: hex('56'),
  memo: tx,
  amount: '10001',
  chain: 4217,
})) {
  test('reject wrong ' + key, () =>
    assert.ok(!matches(receipt, { ...order, [key]: value }, tx)),
  )
}
for (const [name, change] of Object.entries({
  revert: { status: 'reverted' },
  empty: { logs: [] },
  removed: { logs: [{ ...log, removed: true }] },
  malformed: { logs: [{ ...log, data: '0x' }] },
  substitution: { transactionHash: memo },
  unrelated: { logs: [{ ...log, topics: [tx, ...log.topics.slice(1)] }] },
})) {
  test(name, () => assert.ok(!matches({ ...receipt, ...change }, order, tx)))
}
test('official MPP codec and attribution bind challenge and realm', () => {
  const realm = 'demo.local',
    challenge = 'opaque_challenge_12345'
  const encoded = Receipt.serialize({
    method: 'tempo',
    reference: tx,
    status: 'success',
    timestamp: '2026-10-02T06:40:43Z',
  })
  assert.equal(reference(encoded), tx)
  assert.throws(() => reference('bad'))
  const event = Attribution.encode({
    serverId: realm,
    challengeId: challenge,
    clientId: 'test',
  })
  const r = {
    ...receipt,
    logs: [{ ...log, topics: [...log.topics.slice(0, 3), event] }],
  }
  assert.ok(matches(r, { ...terms, challenge, realm }, tx))
  assert.ok(!matches(r, { ...terms, challenge: challenge + '1', realm }, tx))
  assert.ok(!matches(r, { ...terms, challenge, realm: 'other' }, tx))
})
test('restart after lost response and late settlement', run)
async function setup(t, lookup = async () => 'matched') {
  const settings = fixture()
  const session = await start(settings, ':memory:', lookup)
  t.after(session.close)
  const [m, w, r, other] = session.clients
  const { id } = await m.open(terms)
  return { id, m, w, r, other, settings, port: session.port }
}
test('tenant isolation, reader scope and no credential reflection', async (t) => {
  const { id, m, w, r, other, settings, port } = await setup(t)
  await assert.rejects(other.get(id), /404/)
  assert.deepEqual(await other.list(), [])
  await assert.rejects(r.open(terms), /403/)
  await assert.rejects(w.open(terms), /403/)
  await assert.rejects(m.act(id, 'claim'), /403/)
  await assert.rejects(connect('wrong', port).list(), /401/)
  const res = await fetch('http://127.0.0.1:' + port + '/cases', {
    headers: {
      authorization: 'Bearer ' + settings.tokens[0].secret,
      origin: 'https://untrusted.example',
    },
  })
  assert.equal(res.status, 403)
  const raw = await res.text()
  assert.ok(!raw.includes(settings.tokens[0].secret))
  assert.deepEqual(Object.keys(await r.get(id)), [
    'id',
    'state',
    'next',
    'history',
  ])
})
test('same intent stable, changed requirements conflict', async (t) => {
  const { m, id } = await setup(t)
  assert.equal((await m.open(terms)).id, id)
  await assert.rejects(m.open({ ...terms, amount: '200' }), /409/)
  await assert.rejects(
    m.open({ ...terms, requestDigest: 'b'.repeat(64) }),
    /409/,
  )
  await assert.rejects(m.open({ ...terms, secret: 'no' }), /400/)
  for (const amount of ['0', '1.2', 10000, '01', '-1'])
    await assert.rejects(m.open({ ...terms, amount }), /400/)
})
test('over limit, wrong destination and revocation deny work', async (t) => {
  const { m, id, w } = await setup(t)
  for (const change of [{ amount: '10001' }, { payee: hex('55') }]) {
    const a = await m.open({ ...terms, key: randomUUID(), ...change })
    assert.equal(a.state, 'denied')
    await assert.rejects(m.observe(a.id, tx), /409/)
  }
  await m.act(id, 'revoked')
  assert.equal((await m.observe(id, tx)).state, 'review')
  await assert.rejects(w.act(id, 'claim'), /409/)
})
test('pending lookup survives exception and binds reference', async (t) => {
  const { m, id, w } = await setup(t, async () => {
    throw Error('confidential')
  })
  assert.equal((await m.observe(id, tx)).state, 'unknown')
  await assert.rejects(m.observe(id, memo), /409/)
  await assert.rejects(w.act(id, 'claim'), /409/)
  assert.ok(!JSON.stringify(await m.get(id)).includes('confidential'))
})
test('no double admission, stale completion or automatic retry after crash', async (t) => {
  const { m, id, w } = await setup(t)
  await m.observe(id, tx)
  const attempts = await Promise.allSettled(
    Array.from({ length: 12 }, () => w.act(id, 'claim')),
  )
  assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1)
  await assert.rejects(
    w.act(id, 'stored', { attempt: randomUUID(), result: randomUUID() }),
    /409/,
  )
  assert.equal((await w.act(id, 'uncertain')).state, 'review')
  await assert.rejects(w.act(id, 'claim'), /409/)
  assert.equal((await m.act(id, 'refund_requested')).state, 'refund_review')
})
test('missing delivery routes to review and reference cannot be reused', async (t) => {
  const { m, id } = await setup(t)
  await m.observe(id, tx)
  assert.equal((await m.act(id, 'missing')).state, 'review')
  const second = await m.open({ ...terms, key: randomUUID() })
  await assert.rejects(m.observe(second.id, tx), /409/)
})
test('two SQLite writers serialize admission across threads', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bursar-test-'))
  const path = join(dir, 'db'),
    { policies, tokens } = fixture(),
    tenant = tokens[0].tenant
  const db = new Ledger(path, policies, async () => 'matched')
  try {
    const { id } = db.open(tenant, terms)
    await db.reconcile(tenant, id, tx)
    const code = `import {workerData as x,parentPort} from 'node:worker_threads'
      import {Ledger} from '${new URL('../ledger.js', import.meta.url)}'
      const db=new Ledger(x.path,x.policies)
      try {db.action(x.tenant,x.id,'claim');parentPort.postMessage(200)}
      catch(e){parentPort.postMessage(e.status)}
      finally{db.db.close()}`
    const results = await Promise.all(
      [1, 2].map(
        () =>
          new Promise((resolve, reject) => {
            const w = new Worker(
              new URL('data:text/javascript,' + encodeURIComponent(code)),
              { workerData: { path, policies, tenant, id } },
            )
            w.once('message', resolve)
            w.once('error', reject)
          }),
      ),
    )
    assert.deepEqual(results.sort(), [200, 409])
  } finally {
    db.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('policy disabled on restart freezes previously admitted purchase', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bursar-policy-'))
  const path = join(dir, 'db'),
    { policies, tokens } = fixture(),
    tenant = tokens[0].tenant
  let db = new Ledger(path, policies, async () => 'matched')
  try {
    const { id } = db.open(tenant, terms)
    await db.reconcile(tenant, id, tx)
    db.db.close()
    policies[tenant].enabled = false
    db = new Ledger(path, policies)
    assert.equal(db.read(tenant, id).state, 'review')
    assert.throws(() => db.action(tenant, id, 'claim'))
  } finally {
    db.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
test('invalid MPP evidence never authorizes a worker or persists credentials', async (t) => {
  const { m, id, w } = await setup(t, async () => 'mismatch')
  await assert.rejects(m.observe(id, 'Payment secret'), /400/)
  assert.equal((await m.get(id)).state, 'allowed')
  const encoded = Receipt.serialize({
    method: 'tempo',
    status: 'success',
    timestamp: '2026-10-02T06:40:43Z',
    reference: tx,
    private: 'confidential',
  })
  const c = await m.observe(id, encoded)
  assert.equal(c.state, 'review')
  assert.ok(!JSON.stringify(c).includes('confidential'))
  assert.ok(!JSON.stringify(c).includes(encoded))
  await assert.rejects(w.act(id, 'claim'), /409/)
})
test('revocation wins while evidence is in flight', async (t) => {
  const started = Promise.withResolvers(),
    finish = Promise.withResolvers()
  const { m, id } = await setup(t, async () => {
    started.resolve()
    return finish.promise
  })
  const pending = m.observe(id, tx)
  await started.promise
  await m.act(id, 'revoked')
  finish.resolve('matched')
  assert.equal((await pending).state, 'review')
})
