// Same decision table drives the browser lab and the local ledger.
export const transitions = {
  allowed: {
    timeout: 'unknown',
    matched: 'paid',
    revoked: 'blocked',
    mismatch: 'review',
  },
  unknown: {
    lookup_timeout: 'unknown',
    matched: 'paid',
    revoked: 'blocked',
    mismatch: 'review',
  },
  blocked: { matched: 'review' },
  paid: { claim: 'working', revoked: 'review', missing: 'review' },
  working: { stored: 'ready', uncertain: 'review' },
  review: { refund_requested: 'refund_review' },
}
export const advice = {
  denied: 'Policy denied. Do not pay.',
  allowed: 'Await external payment evidence.',
  unknown: 'Recheck the same reference. Do not pay again.',
  blocked: 'Stop. Authorization was withdrawn.',
  paid: 'Merchant may claim work once.',
  working: 'Check the worker. Never launch a second attempt.',
  ready: 'Fetch the stored result without repeating work.',
  review: 'Inspect merchant records before taking action.',
  refund_review: 'Refund review requested. No money moved.',
}
export function move(state, event) {
  const next = transitions[state]?.[event]
  if (typeof next !== 'string') throw new Error('invalid transition')
  return next
}
