// Synthetic data for the offline demo and tests only.
import { encodeAbiParameters, encodeEventTopics, parseAbi } from 'viem';

export const merchant = '0x' + 'ab'.repeat(20);
export const token = '0x' + 'cd'.repeat(20);
export const price = 10_000n;
export const txHash = '0x' + '11'.repeat(32);

const abi = parseAbi([
  'event TransferWithMemo(address indexed from, address indexed to, uint256 value, bytes32 indexed memo)',
]);

export function syntheticReceipt(memo, { to = merchant, address = token, value = price } = {}) {
  return {
    status: 'success',
    logs: [{
      address,
      topics: encodeEventTopics({
        abi,
        eventName: 'TransferWithMemo',
        args: { from: '0x' + 'ef'.repeat(20), to, memo },
      }),
      data: encodeAbiParameters([{ type: 'uint256' }], [value]),
    }],
  };
}
