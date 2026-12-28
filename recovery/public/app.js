import { move, advice } from './state.js'
const $ = (s) => document.querySelector(s)
const scenarios = [
  [
    'Lost response',
    'The merchant saved the result. The response never arrived.',
    'matched claim stored lost recover',
  ],
  [
    'Late settlement',
    'The RPC timed out. Observe the same transaction once more.',
    'timeout matched claim stored',
  ],
  [
    'Worker offline',
    'The transfer matched. No worker claimed the purchase.',
    'matched missing refund_requested',
  ],
  [
    'Crash after claim',
    'The downstream service may have acted. Its outcome is unknown.',
    'matched claim uncertain refund_requested',
  ],
  [
    'Wrong recipient',
    'The transaction succeeded but paid another address.',
    'mismatch',
  ],
  [
    'Revoked access',
    'The operator withdrew permission before settlement arrived.',
    'timeout revoked matched',
  ],
  [
    'Over budget',
    'The requested amount exceeds the configured per-purchase limit.',
    'denied',
  ],
]
const labels = {
  allowed: 'Policy approved',
  denied: 'Policy denied',
  lookup_timeout: 'Lookup timed out',
  observing: 'Reference recorded',
  timeout: 'Lookup timed out',
  matched: 'Transfer matched',
  claim: 'Worker admitted',
  stored: 'Result recorded',
  lost: 'Response dropped',
  recover: 'Result recovered',
  uncertain: 'Worker outcome unknown',
  mismatch: 'Transfer mismatch',
  revoked: 'Policy revoked',
  missing: 'Delivery missing',
  refund_requested: 'Refund review opened',
}
const actions = {
  timeout: 'Time out lookup',
  matched: 'Match transfer',
  claim: 'Claim work',
  stored: 'Save result',
  lost: 'Drop response',
  recover: 'Recover result',
  uncertain: 'Crash worker',
  mismatch: 'Check recipient',
  revoked: 'Revoke access',
  missing: 'Flag missing work',
  refund_requested: 'Request review',
}
let selected = 0,
  index = 0,
  rows = [],
  local = false,
  report
function simulation() {
  const [title, detail, sequence] = scenarios[selected]
  const events = sequence.split(' ')
  let state = events[0] === 'denied' ? 'denied' : 'allowed'
  const history = [{ event: state }]
  for (const event of events.slice(0, index)) {
    if (event === 'denied') continue
    if (!['lost', 'recover'].includes(event)) state = move(state, event)
    history.push({ event })
  }
  return {
    source: 'synthetic',
    id: 'LAB-0' + (selected + 1),
    title,
    detail,
    state,
    history,
    next:
      history.at(-1).event === 'lost'
        ? 'The client timed out. Check the saved result before retrying.'
        : history.at(-1).event === 'recover'
          ? 'Returned result R-17. One work admission.'
          : advice[state],
    upcoming: state === 'denied' ? undefined : events[index],
    amount: state === 'denied' ? '10001' : '10000',
    chain: 42431,
  }
}
function node(tag, value) {
  const el = document.createElement(tag)
  el.textContent = value
  return el
}
function render() {
  $('form').hidden = !local
  $('#intro').hidden = local
  $('.proof').hidden = local
  $('#lab').setAttribute('aria-pressed', String(!local))
  $('#ops').setAttribute('aria-pressed', String(local))
  $('#kind').textContent = local ? 'RECENT CASES' : 'SYNTHETIC CASES'
  const items = local
    ? rows.map((c) => c.id.slice(0, 8) + ' · ' + c.state)
    : scenarios.map((s) => s[0])
  const previousScroll = $('#cases').scrollLeft
  $('#cases').replaceChildren(
    ...items.map((name, i) => {
      const b = node('button', name)
      b.setAttribute('aria-pressed', String(selected === i))
      b.onclick = () => {
        selected = i
        index = 0
        render()
      }
      return b
    }),
  )
  $('#cases').scrollLeft = previousScroll
  const c = local ? rows[selected] : simulation()
  report = c
  $('article').hidden = $('.history').hidden = !c
  if (!c) return
  $('#ref').textContent = local ? c.id : c.id + ' / ' + c.amount + ' BASE UNITS'
  $('#title').textContent = c.title || 'Merchant record'
  $('#detail').textContent =
    c.detail || 'Read-only snapshot. Reload to see new evidence.'
  $('#badge').textContent = c.state
  $('#next').textContent = c.next
  $('#track').replaceChildren(
    ...['allowed', 'matched', 'claim', 'stored'].map((e, i) => {
      const done = c.history.some((h) => h.event === e)
      const el = node(
        'div',
        (done ? '✓ ' : '') + ['Policy', 'Payment', 'Work', 'Result'][i],
      )
      if (done) el.className = 'done'
      return el
    }),
  )
  $('ol').replaceChildren(
    ...c.history.map((h) =>
      node(
        'li',
        (labels[h.event] || h.event) +
          (h.at ? ' · ' + new Date(h.at).toISOString() : ''),
      ),
    ),
  )
  $('#note').textContent = local
    ? 'Reader view excludes references, credentials and result IDs.'
    : 'Synthetic only. No wallet or RPC. A receipt cannot tell you whether the work ran.'
  $('#step').hidden = local
  $('#step').textContent = c.upcoming ? actions[c.upcoming] : 'Replay'
  $('#reset').hidden = local
}
$('#step').onclick = () => {
  index = report.upcoming ? index + 1 : 0
  render()
}
$('#reset').onclick = () => {
  index = 0
  render()
}
$('#export').onclick = () => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
  )
  a.download = report.id + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
let generation = 0
function switchMode(value) {
  generation++
  local = value
  rows = []
  selected = index = 0
  $('input').value = ''
  render()
}
$('#lab').onclick = () => switchMode(false)
$('#ops').hidden = location.origin !== 'http://127.0.0.1:4317'
$('#ops').onclick = () => switchMode(true)
$('#clear').onclick = () => switchMode(false)
$('form').onsubmit = async (e) => {
  e.preventDefault()
  const request = ++generation
  const secret = $('input').value
  $('input').value = ''
  try {
    const res = await fetch('/cases', {
      redirect: 'error',
      headers: { authorization: 'Bearer ' + secret },
    })
    if (!res.ok) throw Error()
    const data = await res.json()
    if (request !== generation) return
    rows = data
    selected = 0
    render()
    if (!rows.length) $('#kind').textContent = 'NO CASES YET'
  } catch {
    if (request === generation) {
      rows = []
      render()
      $('#kind').textContent = 'CHECK READER ACCESS'
    }
  }
}
render()
