import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { Receipt } from 'mppx'
import { reference } from '../tempo.js'
import { tx } from '../demo.js'

test('local official MPP server challenge and policy preflight, no funding', () => {
  const output = execFileSync(process.execPath, ['moderato.js'], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH },
  })
  assert.match(output, /Verified local MPP 402/)
  assert.doesNotMatch(output, /0x[0-9a-f]{64}|Bearer|Authorization|credential/i)
})
test('non-Tempo or malformed settlement references rejected', () => {
  const receipt = {
    method: 'stripe',
    reference: tx,
    status: 'success',
    timestamp: '2026-10-02T06:40:43Z',
  }
  assert.throws(() => reference(Receipt.serialize(receipt)))
  assert.throws(() =>
    reference(
      Receipt.serialize({
        ...receipt,
        method: 'tempo',
        reference: 'not-a-hash',
      }),
    ),
  )
})
