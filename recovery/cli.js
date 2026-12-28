#!/usr/bin/env node
import { randomBytes, randomUUID } from 'node:crypto'
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { connect } from './client.js'
process.umask(0o077)
const home = process.env.BURSAR_HOME || join(homedir(), '.bursar-recovery')
const file = join(home, 'config.json')
const [cmd, id] = process.argv.slice(2)
try {
  if (cmd === 'init') {
    mkdirSync(home, { recursive: true, mode: 0o700 })
    const tenant = randomUUID()
    const demo = '0x' + 'ab'.repeat(20)
    const policies = {
      [tenant]: {
        payer: demo,
        payee: '0x' + 'cd'.repeat(20),
        realm: 'demo.local',
        limit: '10000',
        enabled: false,
      },
    }
    const tokens = ['merchant', 'worker', 'reader'].map((role) => ({
      tenant,
      role,
      secret: randomBytes(32).toString('hex'),
    }))
    writeFileSync(file, JSON.stringify({ policies, tokens }, null, 2), {
      flag: 'wx',
      mode: 0o600,
    })
    console.log('Created', file, 'with policy disabled. Keep private.')
  } else if (cmd === 'serve') {
    const { service } = await import('./server.js')
    const server = service(
      join(home, 'cases.sqlite'),
      JSON.parse(readFileSync(file)),
    )
    server.on('error', () => {
      console.error('Unable to bind')
      process.exitCode = 1
    })
    server.listen(4317, '127.0.0.1', () => console.log('http://127.0.0.1:4317'))
  } else if (['list', 'show', 'mcp'].includes(cmd)) {
    const api = connect(process.env.BURSAR_READER)
    const clean = ({ id, state, next, history }) => ({
      id,
      state,
      next,
      history,
    })
    if (cmd === 'mcp') {
      const { McpServer } =
        await import('@modelcontextprotocol/sdk/server/mcp.js')
      const { StdioServerTransport } =
        await import('@modelcontextprotocol/sdk/server/stdio.js')
      const { z } = await import('zod')
      const server = new McpServer({ name: 'bursar', version: '0.1.0' })
      server.registerTool(
        'purchase_status',
        {
          description:
            'Inspect a purchase or recent cases without payment details or results.',
          inputSchema: { id: z.string().uuid().optional() },
          annotations: { readOnlyHint: true },
        },
        async ({ id }) => {
          const rows = id ? [await api.get(id)] : await api.list()
          return {
            content: [{ type: 'text', text: JSON.stringify(rows.map(clean)) }],
          }
        },
      )
      await server.connect(new StdioServerTransport())
    } else
      console.log(
        JSON.stringify(
          cmd === 'show'
            ? clean(await api.get(id))
            : (await api.list()).map(clean),
          null,
          2,
        ),
      )
  } else console.log('bursar-recovery init | serve | list | show UUID | mcp')
} catch {
  console.error(
    'Check command, local configuration, reader access and service availability.',
  )
  process.exitCode = 1
}
