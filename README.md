# Bursar | AI agent payment reconciliation and result recovery

Your agent paid for a report. The API timed out. You can see the transfer in your wallet, but you still don't have the report. Do you pay again?

I built Bursar so a merchant can look up the original purchase before anyone spends more money. It checks the payment against the order, records which worker took the job and helps the API return the saved result. If the worker disappeared halfway through, that same record tells you where to start investigating.

[Try the interactive Lab](https://bursar-lab.the-web3-wiz-1360.chatgpt.site/) · [Install Bursar Recovery](recovery/README.md) · [Read the paid API experiment](recovery/CASE.md)

**Developer preview.** The local service runs on Node.js and SQLite. I tested a Machine Payments Protocol (MPP) charge on Tempo Moderato and x402 settlement in a separate local EVM experiment. The public Lab simulates seven failures in your browser. It never connects to a wallet.

## What happens after a payment timeout?

Open **Lost response** in the Lab. The merchant saved the report before the connection dropped. Your API can authenticate the buyer, fetch the original bytes and check them against the stored digest.

Now try **Crash after claim**. The buyer sees the same timeout. This time a worker took the job and left no completion record. If that worker placed an order with another service, running it again could place a second order. Check the downstream record first.

| What the merchant knows | What to do next |
| --- | --- |
| The payment lookup timed out | Keep the outcome unknown. Check the same transaction again. |
| The transfer matches and nobody has claimed the work | Let one worker claim the purchase. |
| A worker claimed it and the outcome is unclear | Stop automatic retries and investigate. |
| The result was recorded | Retrieve the saved bytes. If they're missing or changed, flag the case for review. |

## Run the recovery demo locally

Use Node.js 24 with built-in SQLite. Start in an empty directory and leave port 4317 free for the tests. After installation, these steps need no wallet, RPC or API key.

```sh
git clone --branch feature/purchase-recovery --single-branch https://github.com/theweb3wizard/Bursar.git
cd Bursar/recovery
npm ci --ignore-scripts
npm run demo
npm test
node standalone.js
```

Look for `state: 'ready'` in the demo output. The [example](recovery/demo.js) simulates a late payment match, writes a file, ignores the successful response and restarts the service. It checks that the original bytes come back, rejects an altered file and expects HTTP 409 when another worker tries to claim the same purchase.

Open `bursar-lab.html` from that directory to explore the failures offline. For your own integration, follow the [merchant SDK, HTTP API, operator console and read-only MCP guide](recovery/README.md). Keep the service on loopback and role tokens private.

## What did I verify with MPP and x402?

I paid a local API to calculate the count and mean of 17, 31 and 42. I deliberately closed the connection after the merchant saved the answer. Here's what I could check from each side.

| Evidence | Observed result | Limit |
| --- | --- | --- |
| [Tempo Moderato transfer](https://explore.testnet.tempo.xyz/tx/0x0013226fdc90fa5a79533b63dc6b50893ed0f678e873b8fd600d0b20fcd98995) | The merchant received 10,000 test pathUSD base units. The buyer spent 10,178 including fees. | The chain can't tell you who got the report. |
| [MPP retry experiment](recovery/CASE.md) | I reopened both SQLite databases, restarted Bursar and recreated the MPP processor. Two concurrent retries with the original credential returned HTTP 200 and 402. One calculation ran. The recovered digest matched and the buyer spent zero extra units. | The Node process and server secret stayed available. This tested one Tempo charge flow. |
| [x402 v2 exact EVM](recovery/local-evm/README.md) | The official facilitator settled 10,000 fixture units on local Anvil. The same authorization failed re-verification. | Local test token only. Public-chain settlement and result recovery through x402 are unverified. |

From `recovery/`, run `node mpp-proof.js` to check both recorded MPP transfers over public testnet RPC. A proxy may require `node --use-env-proxy mpp-proof.js`. This read-only check can't reproduce the merchant's execution history. The separate `moderato.js --testnet` harness signs a **new** test payment each time. Never rerun it just because a response went missing.

## Does Bursar prevent duplicate charges?

A timeout alone is never a reason to pay again. Save one purchase UUID and a digest of the order before the first attempt. Reuse both on retry. Bursar stores the purchase in SQLite and admits at most one worker for it. A new key starts a new purchase.

In the experiment, MPP handled credential recovery. Bursar found the merchant's saved answer. An external wallet can still pay twice, and Bursar can't undo a downstream action or issue a refund. See the [design and threat model](recovery/DESIGN.md).

## Can I use my own wallet?

Yes. Keep signing in your existing wallet integration. Give the merchant service a transaction hash or MPP payment receipt. Never send a private key, signed credential or payment authorization to Bursar. The local policy controls work admission. It can't stop an independent signer from spending.

## Who is this for?

If you run a paid API or build AI agents that buy data, use the Lab to decide what your retry logic should do. To recover actual results, the merchant needs to bind the order to the buyer, persist the output and authorize access to it. A buyer with only a transaction hash can't recover a missing file from an unrelated API.

## Looking for the original HTTP 402 invoice SDK?

The [archived invoice tutorial](https://github.com/theweb3wizard/Bursar/blob/366426fad652da74ca9778af0d42202348da9d26/README.md) covers the original [SDK](sdk/), registry, setup, demo and verification evidence. Its custom headers are separate from x402. The in-memory ledger resets on restart and repeat access can run `onPaid` again. Keep the demo local.

**Legacy buyer warning.** The buyer builds a shell command from a merchant challenge and passes a key to a subprocess. Use only a trusted local server and a disposable test wallet. Never commit a key or reuse a funded wallet. The recovery demo above doesn't run the buyer.

## Who built Bursar?

I'm **Khalid Murtala Abdullahi**, also known as **Khalid | The Web3 Wizard**. I built the original invoice prototype for the Tempo track of the [Colosseum Crypto World's Fair](https://colosseum.com/worldsfair). You can find more of my work on [GitHub](https://github.com/theweb3wizard), [my website](https://www.theweb3wizard.xyz/) and [LinkedIn](https://www.linkedin.com/in/theweb3wizard00).

Thanks to [@chenshj73](https://github.com/chenshj73) for reporting the missing recipient check in [issue #6](https://github.com/theweb3wizard/Bursar/issues/6).

See [CONTRIBUTING.md](CONTRIBUTING.md) before changing payment verification. The project requires live testnet evidence for verification, settlement or key-handling changes.

[MIT License](LICENSE) © 2026 Bursar contributors.

If you're working through a similar invoice reconciliation problem in your API, here's [how I can help](https://www.theweb3wizard.xyz/services).
