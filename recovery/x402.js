// An x402 payment identifier is an application correlation key, never settlement.
import {
  PAYMENT_IDENTIFIER,
  declarePaymentIdentifierExtension,
  appendPaymentIdentifierToExtensions,
  extractPaymentIdentifier,
} from '@x402/extensions/payment-identifier'
import { decodePaymentSignatureHeader } from '@x402/core/http'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'

export function identifierRequirement() {
  return { [PAYMENT_IDENTIFIER]: declarePaymentIdentifierExtension(true) }
}
export function bindIdentifier(payload, key) {
  z.string().uuid().parse(key)
  const extensions = appendPaymentIdentifierToExtensions(
    structuredClone(payload.extensions ?? {}),
    key,
  )
  if (extractPaymentIdentifier({ ...payload, extensions }, true) !== key)
    throw Error('Identifier not negotiated')
  return { ...payload, extensions }
}

// expected MUST come from the authenticated merchant order, never the client.
// No signed payloads cross this boundary into the case history.
export async function inspectAuthorization(server, header, expected) {
  if (typeof header !== 'string' || header.length > 16384)
    throw Error('Bad payment header')
  const payment = decodePaymentSignatureHeader(header)
  const { key, requirements, payer, url } = expected
  const auth = payment.payload?.authorization
  if (
    !z.string().uuid().safeParse(key).success ||
    payment.x402Version !== 2 ||
    requirements.scheme !== 'exact' ||
    !requirements.network.startsWith('eip155:') ||
    !isDeepStrictEqual(payment.accepted, requirements) ||
    payment.resource?.url !== url ||
    extractPaymentIdentifier(payment, true) !== key ||
    !auth ||
    auth.from?.toLowerCase() !== payer.toLowerCase() ||
    auth.to?.toLowerCase() !== requirements.payTo.toLowerCase() ||
    auth.value !== requirements.amount ||
    !/^\d+$/.test(auth.validBefore) ||
    BigInt(auth.validBefore) <= BigInt(Math.floor(Date.now() / 1000))
  )
    throw Error('Order mismatch or expired authorization')
  const verdict = await server.verifyPayment(
    payment,
    requirements,
    identifierRequirement(),
  )
  if (!verdict.isValid || verdict.payer?.toLowerCase() !== payer.toLowerCase())
    throw Error('Unverified payment')
  return { key, state: 'authorization_only' }
}
