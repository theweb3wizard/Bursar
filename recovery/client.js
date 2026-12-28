// Loopback only. Never follow redirects with a local bearer credential.
export function connect(secret, port = 4317) {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('invalid port')
  async function call(path, body) {
    const res = await fetch('http://127.0.0.1:' + port + '/cases' + path, {
      redirect: 'error',
      headers: {
        authorization: 'Bearer ' + secret,
        'content-type': 'application/json',
      },
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) throw Error('Bursar HTTP ' + res.status)
    return res.json()
  }
  return {
    list: () => call(''),
    get: (id) => call('/' + id),
    open: (terms) => call('', terms),
    observe: (id, reference) => call('/' + id + '/observe', { reference }),
    act: (id, event, body = {}) => call('/' + id + '/' + event, body),
  }
}

// Run only in a trusted merchant worker. persist() must return a durable UUID
// for the exact bytes, with its own access controls.
export async function fulfill(worker, id, produce, persist) {
  const { attempt, order } = await worker.act(id, 'claim')
  try {
    const bytes = await produce(order)
    const digest = await fingerprint(bytes)
    const result = await persist(id, bytes)
    return await worker.act(id, 'stored', { attempt, result, digest })
  } catch {
    // A lost completion ACK may mean the record is already ready.
    await worker.act(id, 'uncertain').catch(() => {})
    throw Error('Check merchant record before any further action')
  }
}
async function fingerprint(bytes) {
  if (!(bytes instanceof Uint8Array)) throw Error('Expected bytes')
  return Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString(
    'hex',
  )
}
export async function recover(merchant, id, load) {
  const c = await merchant.get(id)
  if (c.state !== 'ready') throw Error('Result unavailable')
  const bytes = await load(id, c.result)
  if ((await fingerprint(bytes)) !== c.digest)
    throw Error('Merchant result changed')
  return bytes
}
