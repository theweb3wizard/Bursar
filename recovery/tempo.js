import { Receipt } from 'mppx'
import { Attribution } from 'mppx/tempo'
import { createPublicClient, http, decodeEventLog, parseAbi } from 'viem'

const client = createPublicClient({
  transport: http('https://rpc.moderato.tempo.xyz', {
    retryCount: 0,
    timeout: 8000,
  }),
})
const abi = parseAbi([
  'event TransferWithMemo(address indexed from,address indexed to,uint256 value,bytes32 indexed memo)',
])
export const token = '0x20c0000000000000000000000000000000000000'
const hash = /^0x[a-f0-9]{64}$/
export function reference(input) {
  if (hash.test(input)) return input
  const receipt = Receipt.deserialize(input)
  if (receipt.method !== 'tempo' || !hash.test(receipt.reference))
    throw Error('invalid reference')
  return receipt.reference
}
export function matches(receipt, terms, tx) {
  if (
    receipt?.status !== 'success' ||
    receipt.transactionHash !== tx ||
    terms.chain !== 42431
  )
    return false
  return receipt.logs.some((log) => {
    if (
      log.removed ||
      log.address?.toLowerCase() !== terms.token ||
      log.topics?.length !== 4 ||
      !/^0x[0-9a-fA-F]{64}$/.test(log.data)
    )
      return false
    try {
      const { args } = decodeEventLog({
        abi,
        topics: log.topics,
        data: log.data,
      })
      const memo = terms.challenge
        ? Attribution.verifyServer(args.memo, terms.realm) &&
          Attribution.verifyChallengeBinding(args.memo, terms.challenge)
        : args.memo === terms.memo
      return (
        memo &&
        args.from.toLowerCase() === terms.payer &&
        args.to.toLowerCase() === terms.payee &&
        args.value === BigInt(terms.amount)
      )
    } catch {
      return false
    }
  })
}
// No RPC address, transaction bytes or credentials come from an HTTP caller.
export async function observe(terms, tx) {
  if (!hash.test(tx) || (await client.getChainId()) !== 42431)
    throw Error('wrong network')
  const receipt = await client.getTransactionReceipt({ hash: tx })
  return matches(receipt, terms, tx) ? 'matched' : 'mismatch'
}
