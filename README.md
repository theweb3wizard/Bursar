# Bursar | Recovery for AI agent purchases

An agent pays for a report. The connection drops. The payment is visible, but did the merchant finish the report? Paying again could buy the same work twice.

[Try the public Lab](https://bursar-lab.the-web3-wiz-1360.chatgpt.site/) · [Read the paid API experiment](recovery/CASE.md) · [Inspect the testnet transfer](https://explore.testnet.tempo.xyz/tx/0x0013226fdc90fa5a79533b63dc6b50893ed0f678e873b8fd600d0b20fcd98995)

I built [Bursar Recovery](recovery/README.md) to keep a record of what happened between the payment and the result. It lets a merchant admit one worker for a purchase, look up the original output after a restart and flag uncertain work for human review. It runs locally with SQLite. The service cannot sign payments or issue refunds.

I tested a paid calculation with the official MPP client and server on Tempo Moderato. I deliberately dropped the response after saving the result and restarted Bursar. In a second run I also recreated the MPP processor with its SQLite replay store. The Node process stayed alive. Two retries with the same credential returned one HTTP 200 and one 402. The calculation ran once. The disposable buyer's test-token balance didn't change on retry. The browser lab simulates this problem without a wallet. A separate [local x402 example](recovery/local-evm/README.md) exercises authorization, settlement and replay rejection on Anvil with a fixture token.

For a read-only chain check, run `node mpp-proof.js` from `recovery/` after installation. The separate opt-in `moderato.js --testnet` experiment creates a disposable test wallet and sends a new testnet transfer. Nothing in the public lab or MCP server runs it.

[Open the standalone lab file](recovery/bursar-lab.html), choose **Download raw file** on GitHub and open it in your browser. No installation is needed for the lab. To reproduce the integration test and rebuild the lab locally:

```sh
git clone --branch feature/purchase-recovery --single-branch https://github.com/theweb3wizard/Bursar.git
cd Bursar/recovery
npm ci --ignore-scripts
npm run demo
node standalone.js
```

Use Node.js 24. Open `recovery/bursar-lab.html` to step through seven synthetic failures in your browser. The [walkthrough](recovery/README.md) covers the operator console, local SDK, CLI and read-only MCP tool. The [case study](recovery/CASE.md) shows what the restart test proves. [Design and trust boundaries](recovery/DESIGN.md) cover the narrow Tempo testnet and MPP support.

**The rest of this page documents the original invoice prototype.** It uses in-memory state. Its buyer examples can sign and send transactions and pass input to a shell. Use the recovery directory above for the new, read-only payment path. [Original snapshot](https://github.com/theweb3wizard/Bursar/tree/366426fad652da74ca9778af0d42202348da9d26).

## Original Bursar | HTTP 402 and stablecoin payment verification for AI agents on Tempo

Two AI agents request a price quote from your API. You send each one a bill for one cent. A one-cent transfer lands in your wallet, and you still have two open invoices.

I built Bursar to answer a simple question. Which invoice can you close?

Bursar is a JavaScript SDK for AI agent payments on the **Tempo Moderato testnet**. It gives each HTTP 402 invoice a unique ID. The agent puts that ID in the transfer memo so your API can match a stablecoin payment to a specific request before returning the quote.

[One-minute demo](#check-a-receipt-offline) · [Receipt checks](#what-makes-a-receipt-match) · [Testnet setup](#run-it-testnet) · [Privacy](#what-can-people-see-onchain) · [About the builder](#who-built-bursar)

## Check a receipt offline

From the repository root, use Node.js 24 and npm. `npm ci` installs the locked dependencies. After that, the tests and demo run without a wallet, private key or RPC connection.

```bash
cd sdk
npm ci
npm test
npm run demo:offline
```

The [demo](sdk/examples/offline.mjs) starts a temporary HTTP server on your machine. It uses the SDK's `billEndpoint` middleware and looks up synthetic receipts in memory. Each run creates a fresh memo.

```text
402 | 10000 base units | open | memo <invoice ID>
402 | wrong merchant | still open
200 | matching receipt | 1 paid invoice
200 | same receipt again | 1 paid invoice
```

Look at the second line. The amount and memo are right, but the money went to someone else. The invoice stays open. That's the detail a transaction hash on its own leaves out.

## How does an agent pay for an API call?

1. **Ask for a quote.** An agent requests `GET /api/price`. The merchant responds with HTTP `402 Payment Required` and four fields. `price` is the amount in base units, `currency` is the token contract, `payTo` is the recipient and `memo` is the 32-byte invoice ID.
2. **Pay the merchant directly.** The buyer calls the TIP-20 token's `transferWithMemo(payTo, price, memo)`. For test pathUSD, 10,000 base units equal 0.01 tokens.
3. **Retry the request.** Send the memo in `X-Bursar-Invoice` and the transaction hash in `X-Bursar-Receipt`. The example merchant checks the receipt against the open invoice, marks it paid and returns the quote.

These are Bursar's own request headers. An HTTP 402 response alone doesn't establish compatibility with another payment protocol.

## What makes a receipt match?

The merchant supplies the expected terms. The [SDK verifier](sdk/src/verify.js) fetches the receipt from Moderato using the transaction hash. Never let the buyer supply the receipt object or set the minimum price.

The transaction must have succeeded. The [receipt matcher](sdk/src/receipt.js) then looks for **one** `TransferWithMemo` event that passes every check.

| Check | Why it matters |
| --- | --- |
| Emitting contract matches the expected token | Another token can emit the same event. |
| Recipient matches the merchant | A transfer to somebody else leaves your bill unpaid. |
| Memo matches the invoice ID | A receipt for one quote can't pay for a different invoice. |
| Amount meets or exceeds the minimum | 9,999 base units fall short of a 10,000-unit bill. |

For a merchant integration, pass `verifyPayment({ token, merchant, invoiceId, txHash, minAmount })`. Use integer base units such as `10000n`. The minimum defaults to `0n`, so set it explicitly. A match returns the amount as a bigint. A mismatch returns `null`. A missing merchant throws before the lookup. The middleware rejects failed lookups with HTTP 402.

### What happens if the buyer retries?

If the connection drops after payment, the same verified request can retrieve the response again. The local ledger records one payment, but `onPaid` runs on **each verified access** to build the response.

If your API issues credits or sends an order, store a unique invoice ID in a durable database and guard that action against duplicates. The example ledger lives in memory and disappears on restart. A matching transfer alone proves neither delivery nor quality. Keep fulfillment records for human review.

## What has been tested?

- **Offline SDK tests.** [PR #7](https://github.com/theweb3wizard/Bursar/pull/7) recorded 18 passes and zero failures. The [receipt tests](sdk/test/receipt.test.js) cover failed transactions, unrelated events, incorrect terms and large integer amounts. The [middleware tests](sdk/test/paywall.test.js) cover concurrent retries, repeat access and attempts to reuse a payment on another invoice.
- **Read-only testnet check.** I looked up an existing [Moderato self-transfer](https://explore.testnet.tempo.xyz/tx/0x86368b96d401c912e575ad55edab28040d5a67f6f77ad19422f187332142bd68). I got the invoice ID and payment hash from the [registry event](https://explore.testnet.tempo.xyz/tx/0xe7ce57905d1888501b0d8b0385fcf492e63c05777d52ba22621f2ec9f41bbbcd) and read the recorded terms with `getInvoice` before fetching the receipt. At a minimum of `10000n`, the verifier returned `10000n`. At `10001n`, it returned `null`. The exact command is in [PR #7](https://github.com/theweb3wizard/Bursar/pull/7).

The registry entry came after the transfer. This historical check used no key and sent no new transaction. It doesn't demonstrate a customer purchase, a prior invoice challenge or the behavior of a hosted dashboard.

## Run it (testnet)

**Use only disposable test wallets on Tempo Moderato, chain ID 42431. Test tokens have no monetary value.** The offline demo above is enough to try invoice reconciliation without sending anything.

### Start the example merchant

From the repository root in a new terminal, replace `YOUR_MERCHANT_ADDRESS` with your public testnet address. Skip the install if you already ran `npm ci`.

```bash
cd sdk
npm install
MERCHANT=YOUR_MERCHANT_ADDRESS node server.js
```

From another terminal, inspect a challenge without paying.

```bash
curl -i http://localhost:4021/api/price
```

Each fresh request opens a new bill. See the local books at `http://localhost:4021/dashboard` or request `GET /api/invoices`. The dashboard also accepts `?api=<merchant-url>`. Use only a merchant you trust because the browser remembers that setting.

### Optional testnet purchase

The [demo buyer](sdk/buyer.mjs) requires Foundry's `cast` in `~/.foundry/bin/` and reads a test-only private key from `.test-wallet` at the repository root. It passes the key to a subprocess and uses the merchant's challenge to construct a shell command. Use a private development machine and only your trusted local server. Never commit a key or reuse a funded wallet.

Replace `YOUR_BUYER_ADDRESS` with the buyer's **public** test address for the faucet. Run these commands from the repository root in the second terminal. The buyer sends a testnet transaction.

```bash
curl -X POST https://rpc.moderato.tempo.xyz -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","method":"tempo_fundAddress","params":["YOUR_BUYER_ADDRESS"],"id":1}'

cd sdk
node buyer.mjs http://localhost:4021/api/price
```

The buyer requests its own invoice, pays it and prints the retry status and response. The earlier curl challenge stays open. To try a second merchant, run `MERCHANT=YOUR_MERCHANT_ADDRESS node merchant2.js` from `sdk/` in another terminal. It serves `/api/translate` on port 4023 for 20,000 base units by default.

The [traffic bot](sdk/traffic.mjs) and [adversarial script](sdk/adv-test.mjs) can send testnet transactions. They aren't part of `npm test`.

## Where does the invoice live?

| Component | Responsibility |
| --- | --- |
| [SDK](sdk/src/index.js) | `billEndpoint` wraps an endpoint, `payInvoice` sends a payment and `getReceivables` reads the merchant's books. See the [middleware](sdk/src/wrap.js) and [merchant example](sdk/server.js). |
| [Dashboard](dashboard/index.html) | Shows bills and receipt links and supports CSV export. The [serverless API](dashboard/api/price.js) has its own verification code. The [serverless books](dashboard/api/invoices.js) read chain history separately from the local SDK ledger. |
| [Solidity registry](contracts/src/BursarInvoiceRegistry.sol) | Records invoices and the payment hash a merchant cites. It never holds funds. A merchant can mark a bill paid, so check the underlying transfer independently. |

Moderato registry v2 is at `0xC3FA070c45F1bDbA8871171F5c950f8C89c0fce1`. Test pathUSD is at `0x20c0000000000000000000000000000000000000`.

To build the contract from the repository root, run `cd contracts && forge build` with Foundry (Solidity 0.8.26). Deployment with `forge create` and `--broadcast` sends a transaction. Neither example needs a new deployment.

## What can people see onchain?

Tempo exposes addresses, amounts, timestamps and memos. A random invoice ID keeps the product name out of the memo. Someone watching timing and amounts may still infer activity. Keep customer details offchain. The local example exposes its invoice list and uses a shared demo view key for CSV export. Keep it local.

Read the [threat model](docs/THREAT_MODEL.md), [merchant integration guide](docs/INTEGRATE.md), [architecture walkthrough](docs/BURSAR_EXPLAINED.md) and [deployment notes](docs/DEPLOY.md).

## Who built Bursar?

I'm **Khalid Murtala Abdullahi**, also known as **Khalid | The Web3 Wizard**. I built Bursar for the Tempo track of the [Colosseum Crypto World's Fair](https://colosseum.com/worldsfair). You can find more of my work on [GitHub](https://github.com/theweb3wizard), [my website](https://www.theweb3wizard.xyz/) and [LinkedIn](https://www.linkedin.com/in/theweb3wizard00).

Thanks to [@chenshj73](https://github.com/chenshj73) for reporting the missing recipient check in [issue #6](https://github.com/theweb3wizard/Bursar/issues/6).

See [CONTRIBUTING.md](CONTRIBUTING.md) before changing payment verification. The project requires live testnet evidence for verification, settlement or key-handling changes.

[MIT License](LICENSE) © 2026 Bursar contributors.

If you're working through a similar invoice reconciliation problem in your API, here's [how I can help](https://www.theweb3wizard.xyz/services).
