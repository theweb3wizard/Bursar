import { createPublicClient, http } from 'viem';
import { matchReceipt, requireMerchant } from './receipt.js';

const client = createPublicClient({
  transport: http('https://rpc.moderato.tempo.xyz'),
});

/**
 * Verify that txHash settles invoiceId: finds a TransferWithMemo log on the
 * token contract whose indexed memo equals the invoice id, with value >= price,
 * AND whose indexed recipient is the merchant.
 * Returns the paid amount (bigint) or null.
 *
 * `merchant` is REQUIRED (fail-closed): without a payee binding, anyone could
 * present a same-token / same-memo / same-amount transfer paid to themselves
 * and be treated as paid (GH issue #6, thanks @chenshj73).
 */
export async function verifyPayment({ token, merchant, invoiceId, txHash, minAmount = 0n }) {
  requireMerchant(merchant);
  const receipt = await client.getTransactionReceipt({ hash: txHash });
  return matchReceipt(receipt, { token, merchant, invoiceId, minAmount });
}
