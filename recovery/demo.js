// Isolated integration fixture. Never attached to the normal service.
import { randomUUID, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { service } from './server.js'
import { readFileSync, writeFileSync } from 'node:fs'
import { connect, fulfill, recover } from './client.js'
import { token } from './tempo.js'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

export const hex = (byte, size = 20) => '0x' + byte.repeat(size)
export const tx = hex('11', 32)
export const terms = {
  key: randomUUID(),
  chain: 42431,
  payer: hex('ab'),
  payee: hex('cd'),
  token,
  amount: '10000',
  requestDigest: 'a'.repeat(64),
}
export function fixture() {
  const tenant = randomUUID()
  const other = randomUUID()
  const policy = {
    payer: terms.payer,
    payee: terms.payee,
    limit: '10000',
    enabled: true,
    realm: 'demo.local',
  }
  const tokens = ['merchant', 'worker', 'reader', 'reader'].map((role, i) => ({
    tenant: i === 3 ? other : tenant,
    role,
    secret: randomBytes(32).toString('hex'),
  }))
  return { policies: { [tenant]: policy, [other]: policy }, tokens }
}
export async function start(settings, path, lookup) {
  const server = service(path, settings, lookup)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const clients = settings.tokens.map((t) => connect(t.secret, port))
  return {
    clients,
    port,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}
export async function run() {
  const dir = mkdtempSync(join(tmpdir(), 'bursar-'))
  const db = join(dir, 'demo.sqlite')
  const settings = fixture()
  let tries = 0,
    session
  try {
    session = await start(settings, db, async () =>
      ++tries === 1 ? 'timeout' : 'matched',
    )
    const [merchant, worker] = session.clients
    const { id } = await merchant.open(terms)
    assert.equal((await merchant.observe(id, tx)).state, 'unknown')
    assert.equal((await merchant.observe(id, tx)).state, 'paid')
    const bytes = Buffer.from('synthetic quote: 42')
    const result = randomUUID()
    await fulfill(
      worker,
      id,
      () => bytes,
      (_, data) => {
        writeFileSync(join(dir, result), data)
        return result
      },
    ) // discard the response
    await session.close()
    session = await start(settings, db, async () => {
      throw Error('no lookup expected')
    })
    const recovered = await session.clients[0].open(terms)
    assert.equal(recovered.result, result)
    const recoveredBytes = await recover(session.clients[0], id, (_, key) =>
      readFileSync(join(dir, key)),
    )
    assert.deepEqual(recoveredBytes, bytes)
    await assert.rejects(
      recover(session.clients[0], id, () => Buffer.from('changed')),
      /changed/,
    )
    assert.equal(recovered.id, id)
    await assert.rejects(session.clients[1].act(id, 'claim'), /409/)
    console.log(
      'Synthetic lookup · SQLite restart · recovered original result locator',
    )
    console.log(await session.clients[2].get(id))
  } finally {
    await session?.close()
    rmSync(dir, { recursive: true, force: true })
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await run()
