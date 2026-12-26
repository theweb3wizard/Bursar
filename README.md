<div align="center">

# BURSAR

**the cash register for AI agents**

[![License: MIT](https://img.shields.io/badge/License-MIT-brass.svg)](LICENSE)
[![Tempo](https://img.shields.io/badge/Settles_on-Tempo_4217-blue.svg)](https://tempo.xyz)
[![Track](https://img.shields.io/badge/Colosseum-World's_Fair_Tempo-gold.svg)](https://colosseum.com/worldsfair)

*AI agents already pay for APIs in stablecoins. Nobody sends the sellers a proper
receipt. Bursar is **invoicing, budgets, and receivables for the machine economy**,
settled on [Tempo](https://tempo.xyz) (chain 4217) via the Machine Payments Protocol.*

*Built for the Colosseum Crypto World's Fair hackathon — Tempo track.*

[Live dashboard](#links) · [Offline demo](#check-a-receipt-offline) · [Testnet](#run-it-testnet) · [How a sale happens](#how-a-sale-happens) · [Privacy](#privacy-honestly) · [Deep explainer](docs/BURSAR_EXPLAINED.md)

</div>

---

## How a sale happens

| # | Step | What happens |
|---|------|--------------|
| 1 | Ask | Agent calls your API → gets `402` with a price and a bill number. |
| 2 | Pay | Agent sends one stablecoin transfer with the bill number in the memo (~0.5s on Tempo). |
| 3 | Receipt | Bursar checks the payment against the chain, flips the bill to paid, logs the invoice. |

> No accounts. No API keys. If it can make an HTTP call and hold a key, it can pay you.

---

## Privacy, honestly

Tempo is a transparent chain and we never claim otherwise. What competitors can't
learn: **what was bought, which product earns what, or whose strategy is whose**
— memos are opaque IDs, meaning lives offchain. What auditors get: full books via
view-key CSV export. See [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md).

---

## Repo layout

| Directory | Contents |
|-----------|----------|
| `contracts/` | `BursarInvoiceRegistry.sol` (Foundry). Non-custodial invoice registry; settlement is direct wallet-to-wallet, this contract never holds funds. Deployed on Tempo Moderato testnet: `0xC3FA070c45F1bDbA8871171F5c950f8C89c0fce1` |
| `sdk/` | Merchant middleware (`src/wrap.js`), onchain receipt verifier (`src/verify.js`), example merchants (`server.js`, `merchant2.js`), demo buyer (`buyer.mjs`), volume bot (`traffic.mjs`) |
| `dashboard/` | Single-file merchant ledger (KPIs, receipt modal, competitor view, audit export) |
| `docs/` | `INTEGRATE.md` (5-min merchant guide), `THREAT_MODEL.md` |

---

## Check a receipt offline

A transaction hash tells you which transaction to look up. Did it pay **this
merchant for this invoice**? The SDK checks for a successful receipt with a
single matching `TransferWithMemo` log. The token contract, recipient and memo
must match, and the amount must meet the invoice price in integer base units.

```bash
cd sdk
npm ci                  # install locked dependencies once
npm test
npm run demo:offline
```

Tested with Node.js 24. After installation both commands run without a wallet,
key or RPC connection. The [demo](sdk/examples/offline.mjs) uses the SDK's
`billEndpoint` middleware on loopback and looks up synthetic receipts in memory.
Each run issues a fresh invoice memo.

```text
402 | 10000 base units | open | memo <invoice ID>
402 | wrong merchant | still open
200 | matching receipt | 1 paid invoice
200 | same receipt again | 1 paid invoice
```

A verified retry can retrieve the response again. The in-memory ledger marks
the invoice paid once, but `onPaid` runs on each verified access to build the
response. Keep one-time fulfillment separate and deduplicate it by invoice ID.

For live verification, use `verifyPayment` with the merchant and minimum amount.
It fetches the receipt from Tempo Moderato. Never trust a receipt object supplied
by a buyer. The offline checks cover SDK behavior only. They do not verify the
deployed dashboard or a live transfer. A matching transfer cannot establish
service delivery or quality. Disputes still need human review.

## Run it (testnet)

```bash
# 1. Merchant ( Terminal 1 )
cd sdk && npm install && node server.js        # :4021, market-data API at $0.01
node merchant2.js                              # :4023 needs MERCHANT env, translate API at $0.02

# 2. Fund a test wallet from Tempo's public faucet (worthless test tokens)
curl -X POST https://rpc.moderato.tempo.xyz -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","method":"tempo_fundAddress","params":["YOUR_ADDRESS"],"id":1}'

# 3. Buy something as an agent ( Terminal 2 )
node buyer.mjs http://localhost:4021/api/price

# 4. Open the books
http://localhost:4021/dashboard
```

Contracts: `cd contracts && forge build` (solc 0.8.26). Deploy: `forge create` with `--broadcast`.

---

## Links

| | |
|---|---|
| Live dashboard | https://bursar-ruby.vercel.app/ (append `?api=<merchant-url>` to point at a live merchant) |
| Colosseum submission | *(added at submission)* |
| Demo video | *(added Day 9)* |
| Registry contract (Moderato) | `0xC3FA070c45F1bDbA8871171F5c950f8C89c0fce1` |

---

## License

MIT — see [LICENSE](LICENSE).
