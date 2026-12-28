# x402 v2 settlement on a disposable local chain

This optional exercise runs on Linux x86-64. Install the parent recovery package first. From `recovery/` run:

```sh
cd local-evm
npm ci --ignore-scripts
npm test
```

The script starts a fresh Anvil instance on a random loopback port with chain ID 31337. No RPC URL, account or network credentials are accepted from the caller. It deploys a minimal local token, creates disposable accounts and uses the official x402 exact EVM client, resource server and facilitator libraries in process.

The buyer starts with 100,000 fixture units. The Bursar adapter checks the payment identifier and authorization before settlement. At that point the recipient still has zero units. The resource server then calls the facilitator's settlement method. The script verifies the transaction receipt and final balances of 90,000 and 10,000. It resubmits the same authorization for verification and expects rejection. It shuts down the chain afterward.

[Fixture.sol](Fixture.sol) implements only the transfer overload needed here, using OpenZeppelin components. It is not a production token. The experiment uses a synthetic asset and local gas. There is no public facilitator, real money, hosted payment endpoint or automatic work admission. This separate test package pins a patched tmp dependency for the Solidity compiler.
