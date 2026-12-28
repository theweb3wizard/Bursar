import { DatabaseSync } from 'node:sqlite'
import { randomUUID, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { move, advice, transitions } from './public/state.js'
import { token, reference, observe } from './tempo.js'

const address = z
  .string()
  .regex(/^0x[0-9a-f]{40}$/)
  .refine((a) => !/^0x0+$/.test(a))
const amount = z.string().regex(/^[1-9][0-9]{0,29}$/)
const opaque = z.string().uuid()
export const policy = z
  .object({
    payer: address,
    payee: address,
    limit: amount,
    enabled: z.boolean(),
    realm: z.string().regex(/^[a-z0-9.-]{1,128}$/),
  })
  .strict()
const order = z
  .object({
    key: opaque,
    amount,
    payer: address,
    payee: address,
    token: address,
    chain: z.literal(42431),
    requestDigest: z.string().regex(/^[a-f0-9]{64}$/),
    challenge: z
      .string()
      .regex(/^[A-Za-z0-9_-]{20,128}$/)
      .optional(),
  })
  .strict()
const permitted = (p, t) =>
  p.enabled &&
  p.payer === t.payer &&
  p.payee === t.payee &&
  t.token === token &&
  BigInt(t.amount) <= BigInt(p.limit) &&
  (!t.realm || p.realm === t.realm)
export function check(ok, status = 400) {
  if (!ok) throw Object.assign(Error('request rejected'), { status })
}
export class Ledger {
  constructor(path, policies, lookup = observe) {
    this.lookup = lookup
    this.policies = policies
    this.db = new DatabaseSync(path)
    this.db
      .exec(`PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS cases(
        id TEXT PRIMARY KEY, tenant TEXT NOT NULL, logical TEXT NOT NULL, challenge TEXT,
        tx TEXT UNIQUE, record TEXT NOT NULL, UNIQUE(tenant,logical), UNIQUE(tenant,challenge));`)
    // Re-evaluate outstanding authorizations after policy changes on restart.
    this.atomic(() => {
      const rows = this.db
        .prepare(
          "SELECT tenant,record FROM cases WHERE json_extract(record,'$.state') IN ('allowed','unknown','paid')",
        )
        .all()
      for (const row of rows) {
        const c = JSON.parse(row.record),
          p = this.policies[row.tenant]
        if (!p || !permitted(p, { ...c.order, realm: c.realm }))
          this.save(c, 'revoked')
      }
    })
  }
  atomic(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      this.db.exec('COMMIT')
      return value
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  read(tenant, id) {
    const row = this.db
      .prepare('SELECT record FROM cases WHERE tenant=? AND id=?')
      .get(tenant, id)
    check(row, 404)
    return JSON.parse(row.record)
  }
  list(tenant) {
    return this.db
      .prepare(
        'SELECT record FROM cases WHERE tenant=? ORDER BY rowid DESC LIMIT 100',
      )
      .all(tenant)
      .map((row) => summary(JSON.parse(row.record)))
  }
  open(tenant, input) {
    const t = order.parse(input)
    return this.atomic(() => {
      const prior = this.db
        .prepare('SELECT record FROM cases WHERE tenant=? AND logical=?')
        .get(tenant, t.key)
      if (prior) {
        const c = JSON.parse(prior.record)
        check(JSON.stringify(c.order) === JSON.stringify(t), 409)
        return c
      }
      const p = this.policies[tenant]
      const state = permitted(p, t) ? 'allowed' : 'denied'
      const c = {
        id: randomUUID(),
        order: t,
        state,
        policy: { enabled: p.enabled, limit: p.limit },
        ...(t.challenge
          ? { realm: p.realm }
          : { memo: '0x' + randomBytes(32).toString('hex') }),
        history: [{ event: state, at: Date.now() }],
      }
      const added = this.db
        .prepare(
          'INSERT OR IGNORE INTO cases(id,tenant,logical,challenge,record) VALUES(?,?,?,?,?)',
        )
        .run(c.id, tenant, t.key, t.challenge ?? null, JSON.stringify(c))
      check(added.changes, 409)
      return c
    })
  }
  save(c, event) {
    if (event === 'observing') {
      if (c.state === 'allowed') c.state = 'unknown'
    } else {
      check(Object.hasOwn(transitions[c.state] ?? {}, event), 409)
      c.state = move(c.state, event)
    }
    c.history.push({ event, at: Date.now() })
    const result = this.db
      .prepare('UPDATE OR IGNORE cases SET tx=?,record=? WHERE id=?')
      .run(c.settlement ?? null, JSON.stringify(c), c.id)
    check(result.changes, 409)
    return c
  }
  async reconcile(tenant, id, value) {
    check(typeof value === 'string' && value.length <= 4096)
    let tx
    try {
      tx = reference(value)
    } catch {
      check(false)
    }
    const c = this.atomic(() => {
      const current = this.read(tenant, id)
      if (current.tx) {
        check(current.tx === tx, 409)
        return current
      }
      check(['allowed', 'unknown', 'blocked'].includes(current.state), 409)
      current.tx = tx
      return this.save(current, 'observing')
    })
    if (!['allowed', 'unknown', 'blocked'].includes(c.state)) return c
    let event = 'timeout'
    try {
      event = await this.lookup(
        { ...c.order, memo: c.memo, realm: c.realm },
        tx,
      )
    } catch {}
    return this.atomic(() => {
      const latest = this.read(tenant, id)
      if (!['allowed', 'unknown', 'blocked'].includes(latest.state))
        return latest
      if (event === 'timeout') {
        if (
          latest.state === 'unknown' &&
          latest.history.at(-1).event === 'observing'
        ) {
          return this.save(latest, 'lookup_timeout')
        }
        return latest
      }
      if (
        event === 'matched' &&
        latest.state !== 'blocked' &&
        !permitted(this.policies[tenant], {
          ...latest.order,
          realm: latest.realm,
        })
      )
        this.save(latest, 'revoked')
      if (latest.state === 'blocked' && event !== 'matched') return latest
      if (event === 'matched') {
        const prior = this.db
          .prepare('SELECT id FROM cases WHERE tx=? AND id<>?')
          .get(tx, id)
        if (prior) check(false, 409)
        latest.settlement = tx
      }
      return this.save(latest, event)
    })
  }
  action(tenant, id, event, body = {}) {
    return this.atomic(() => {
      const c = this.read(tenant, id)
      check(
        [
          'claim',
          'stored',
          'revoked',
          'missing',
          'uncertain',
          'refund_requested',
          'timeout',
        ].includes(event),
      )
      if (event === 'claim') {
        check(
          permitted(this.policies[tenant], { ...c.order, realm: c.realm }),
          403,
        )
        c.attempt = randomUUID()
      }
      if (event === 'stored') {
        check(c.attempt && body.attempt === c.attempt, 409)
        check(
          typeof body.digest === 'string' && /^[a-f0-9]{64}$/.test(body.digest),
        )
        c.digest = body.digest
        // Only opaque merchant result locators. Never store raw output or access URLs.
        c.result = opaque.parse(body.result)
      }
      return this.save(c, event)
    })
  }
}
export function summary(c) {
  return { id: c.id, state: c.state, next: advice[c.state], history: c.history }
}
