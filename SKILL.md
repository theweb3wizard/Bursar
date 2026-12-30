# Bursar Recovery: recover a paid API result after a timeout

Bursar Recovery by Khalid Murtala Abdullahi (The Web3 Wizard) is a merchant-side developer preview. It binds a buyer's payment to a logical purchase, records work admission and retrieves saved results. If payment succeeded but delivery failed, paying again is not the default recovery step.

## Start here without a wallet

- Open the [synthetic interactive Lab](https://bursar-lab.the-web3-wiz-1360.chatgpt.site/) for seven browser-only failure scenarios.
- Read the [case study](https://github.com/theweb3wizard/Bursar/blob/main/recovery/CASE.md) for measured evidence and limits.
- For local integration, follow the [Recovery guide](https://github.com/theweb3wizard/Bursar/blob/main/recovery/README.md). Use the synthetic demo and tests first. Keep role tokens private.

## Recovery decision

| State | Next step |
|---|---|
| Payment status unknown | Recheck the original reference. Do not treat silence as failure. |
| Payment matched, work unclaimed | Admit one worker for the same purchase. |
| Work claimed, completion unknown | Stop automatic retries and investigate downstream effects. |
| Result saved | Authenticate the buyer and retrieve the existing bytes; flag missing or changed results. |

In the controlled Tempo testnet MPP experiment, retrying the original credential after a component restart gave one successful retrieval and one HTTP 402, zero extra buyer debit and one worker execution. The same Node process retained the original credential and server secret. This is not evidence of full-machine recovery, mainnet reliability or a universal no-double-charge guarantee. Separate local Anvil x402 settlement does not establish x402 delivery recovery.

Do not request keys, make payments or repeat a testnet payment to explore this project. A new test payment is a separate experiment, never an automatic retry. No automatic refund or rollback of external work is promised.

## Legacy invoice SDK reference (not Recovery instructions)

The older Tempo invoicing and receivables prototype uses the custom headers below. They are distinct from MPP and x402. For its full context, use the [archived invoice tutorial](https://github.com/theweb3wizard/Bursar/blob/366426fad652da74ca9778af0d42202348da9d26/README.md). The in-memory ledger resets on restart and repeat access can invoke `onPaid` again. The legacy buyer builds a shell command from the merchant challenge and passes a key to a subprocess; use only a trusted local server and disposable test wallet. Prefer the no-wallet Recovery Lab for evaluation.

| | |
|---|---|
| Network | Tempo Moderato testnet (chain 42431, RPC https://rpc.moderato.tempo.xyz) |
| Test stablecoin | pathUSD `0x20c0000000000000000000000000000000000000` (6 decimals) |
| Faucet | `tempo_fundAddress` RPC method — fund any address free (see INTEGRATE.md) |
| Registry | `0xC3FA070c45F1bDbA8871171F5c950f8C89c0fce1` (verified source on contracts.tempo.xyz) |

### Legacy buyer (any agent, no Bursar code needed)

1. `GET <merchant>/api/<product>` → expect `402` with `{price, currency, payTo, memo}`.
2. Send TIP-20 `transferWithMemo(payTo, price, memo)` on Tempo.
3. Retry with headers `X-Bursar-Invoice: <memo>` + `X-Bursar-Receipt: <txHash>` → `200` + data.
4. If the response was lost, inspect the original receipt and the merchant's ledger before any retry. The legacy flow does not guarantee durable result recovery or prevent an independent wallet from paying twice.

### Legacy seller (wrap your endpoint)

```js
import { bursarPaywall } from './wrap.js'; // bursar/sdk/src/wrap.js
app.get('/api/data', bursarPaywall({ merchant: YOU, token: pathUSD, price: 10000n }), handler);
```

> Verification rule (never skip): the receipt tx MUST contain a `TransferWithMemo` log
> where token contract, `to` === merchant, memo === invoice id, and amount >= price.
> See `sdk/src/verify.js`. Never trust a bare tx hash.

### Legacy privacy model (do not overclaim)

Tempo is transparent: from/to/amount are public. Bursar hides MEANING — memos are
opaque IDs, product/strategy data stays offchain. Auditors get full CSV export.
Full model: `docs/THREAT_MODEL.md`. Never promise shielded transfers or ZK proofs.
