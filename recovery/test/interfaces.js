import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { connect } from '../client.js'
import { terms } from '../demo.js'

test(
  'CLI initializes fail closed and MCP returns only a sanitized case',
  { timeout: 15000 },
  async () => {
    const home = mkdtempSync(join(tmpdir(), 'bursar-cli-'))
    const env = { BURSAR_HOME: home, PATH: process.env.PATH }
    let service, client
    try {
      execFileSync(process.execPath, ['cli.js', 'init'], { env })
      const { tokens } = JSON.parse(readFileSync(join(home, 'config.json')))
      service = spawn(process.execPath, ['cli.js', 'serve'], { env })
      const ready = await Promise.race([
        once(service.stdout, 'data'),
        once(service, 'exit'),
      ])
      assert.match(String(ready[0]), /127.0.0.1:4317/)
      const merchant = connect(tokens[0].secret)
      const c = await merchant.open(terms)
      assert.equal(c.state, 'denied')
      env.BURSAR_READER = tokens[2].secret
      const report = JSON.parse(
        execFileSync(process.execPath, ['cli.js', 'show', c.id], { env }),
      )
      assert.equal(report.state, 'denied')
      client = new Client({ name: 'test', version: '1' })
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: ['cli.js', 'mcp'],
          env,
        }),
      )
      assert.deepEqual(
        (await client.listTools()).tools.map((t) => t.name),
        ['purchase_status'],
      )
      const response = await client.callTool({
        name: 'purchase_status',
        arguments: { id: c.id },
      })
      assert.deepEqual(JSON.parse(response.content[0].text), [report])
      for (const value of [
        terms.payer,
        terms.requestDigest,
        c.memo,
        ...tokens.map((t) => t.secret),
      ])
        assert.ok(!JSON.stringify(response).includes(value))
    } finally {
      await client?.close()
      if (service?.exitCode === null) {
        const done = once(service, 'exit')
        service.kill()
        await done
      }
      rmSync(home, { recursive: true, force: true })
    }
  },
)

test('checked-in lab rebuilds without network or credential controls', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bursar-lab-'))
  try {
    execFileSync(process.execPath, [join(process.cwd(), 'standalone.js')], {
      cwd: dir,
    })
    const page = readFileSync(join(dir, 'bursar-lab.html'), 'utf8')
    assert.equal(page, readFileSync('bursar-lab.html', 'utf8'))
    assert.match(page, /connect-src 'none'/)
    assert.doesNotMatch(page, /fetch\(|<form|<input|authorization:/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
