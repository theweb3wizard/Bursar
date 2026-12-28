import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { Ledger, policy, check, summary } from './ledger.js'

const tenant = z.string().uuid()
const config = z
  .object({
    policies: z.record(tenant, policy),
    tokens: z.array(
      z
        .object({
          tenant,
          role: z.enum(['merchant', 'worker', 'reader']),
          secret: z.string().regex(/^[a-f0-9]{64}$/),
        })
        .strict(),
    ),
  })
  .strict()
export function service(path, settings, lookup) {
  const { policies, tokens } = config.parse(settings)
  check(
    tokens.every((t) => policies[t.tenant]) &&
      new Set(tokens.map((t) => t.secret)).size === tokens.length,
  )
  const ledger = new Ledger(path, policies, lookup)
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Type', 'application/json')
    const send = (data) => res.end(JSON.stringify(data))
    try {
      const base = '127.0.0.1:' + server.address().port
      check(
        req.headers.host === base &&
          (!req.headers.origin || req.headers.origin === 'http://' + base),
        403,
      )
      if (
        req.method === 'GET' &&
        ['/', '/style.css', '/app.js', '/state.js'].includes(req.url)
      ) {
        const name = req.url === '/' ? 'index.html' : req.url.slice(1)
        res.setHeader(
          'Content-Type',
          name.endsWith('html')
            ? 'text/html'
            : name.endsWith('css')
              ? 'text/css'
              : 'text/javascript',
        )
        return res.end(
          readFileSync(new URL('./public/' + name, import.meta.url)),
        )
      }
      const auth = tokens.find(
        (t) => req.headers.authorization === 'Bearer ' + t.secret,
      )
      check(auth, 401)
      const { tenant: t, role } = auth
      const match = /^\/cases(?:\/([a-f0-9-]{36})(?:\/([a-z_]+))?)?$/.exec(
        req.url,
      )
      check(match, 404)
      const [, id, op] = match
      if (req.method === 'GET' && !op) {
        if (!id) return send(ledger.list(t))
        const c = ledger.read(t, id)
        if (role === 'reader') return send(summary(c))
        delete c.attempt
        return send(c)
      }
      check(req.method === 'POST' && role !== 'reader', 403)
      check(req.headers['content-type'] === 'application/json')
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        check(body.length <= 8192, 413)
      }
      const data = JSON.parse(body)
      check(data && typeof data === 'object' && !Array.isArray(data))
      if (!id) {
        check(role === 'merchant', 403)
        const c = ledger.open(t, data)
        delete c.attempt
        return send(c)
      }
      check(
        role ===
          (['claim', 'stored', 'uncertain'].includes(op)
            ? 'worker'
            : 'merchant'),
        403,
      )
      const c =
        op === 'observe'
          ? await ledger.reconcile(t, id, data.reference)
          : ledger.action(t, id, op, data)
      if (op !== 'claim') delete c.attempt
      return send(c)
    } catch (e) {
      res.statusCode = [400, 401, 403, 404, 409, 413].includes(e.status)
        ? e.status
        : e instanceof SyntaxError || e instanceof z.ZodError
          ? 400
          : 500
      send({ error: 'Request rejected', status: res.statusCode })
    }
  })
  server.on('close', () => ledger.db.close())
  return server
}
