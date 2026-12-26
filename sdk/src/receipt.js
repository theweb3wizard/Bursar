import { keccak256, toHex } from 'viem';

const TRANSFER_WITH_MEMO_SIG = keccak256(
  toHex('TransferWithMemo(address,address,uint256,bytes32)')
);

export function requireMerchant(merchant) {
  if (!merchant) throw new Error('verifyPayment: merchant (payee) address is required');
}

/**
 * Match one TransferWithMemo in a trusted, viem-formatted receipt.
 * Returns the transferred base units (bigint) or null. This does not fetch
 * or authenticate the receipt. Never accept receipt objects from a buyer.
 */
export function matchReceipt(receipt, { token, merchant, invoiceId, minAmount = 0n }) {
  requireMerchant(merchant);
  if (!receipt || receipt.status !== 'success') return null;
  const want = invoiceId.toLowerCase();
  const payee = merchant.toLowerCase();
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== token.toLowerCase()) continue;
    if (log.topics[0]?.toLowerCase() !== TRANSFER_WITH_MEMO_SIG.toLowerCase()) continue;
    const to = '0x' + (log.topics[2] || '').slice(-40).toLowerCase();
    if (to !== payee) continue; // paid someone else — not our sale
    if ((log.topics[3] || '').toLowerCase() !== want) continue;
    const value = BigInt(log.data);
    if (value < BigInt(minAmount)) continue;
    return value;
  }
  return null;
}
