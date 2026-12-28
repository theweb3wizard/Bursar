# Bursar Recovery | Did the merchant finish the work?

An agent requests a report. The merchant saves it and sends a response. Somewhere between those two machines, the connection drops. The buyer sees a timeout and the seller sees a completed order.

I want the next request to find that report. I also want the merchant to stop if there's no way to tell whether a worker already sent an order downstream. Those situations look identical from the buyer's side.

Bursar is a local JavaScript service for purchase reconciliation and result recovery. It keeps a durable case for each logical purchase. It checks a narrow class of Tempo payments and records what a trusted merchant worker did next. Bring your own wallet, merchant identity checks and result storage.

**Developer preview.** No mainnet, automatic spend, automatic refund or public API. The original [invoice prototype](../sdk/) is separate. Bursar Recovery doesn't call its buyer scripts or rerun its `onPaid` hook.

## Try a failure in one minute

[Open the public Lab](https://bursar-lab.the-web3-wiz-1360.chatgpt.site/) to try all seven scenarios with no installation or wallet. For the separate paid experiment, see [how I dropped a response after a real Moderato transfer](CASE.md).

For the browser demo alone, [download the standalone HTML](bursar-lab.html) using **Download raw file** and open it locally. No installation is necessary.

Use Node 24.24 or a compatible Node 24 release with built-in SQLite. Start in a new directory. If you already have the review branch checked out, start at `cd recovery` from the repository root.

```sh
git clone --branch feature/purchase-recovery --single-branch https://github.com/theweb3wizard/Bursar.git
cd Bursar
cd recovery
npm ci --ignore-scripts
npm run demo
node standalone.js
```

Open the generated `bursar-lab.html`. Try **Lost response**, then **Crash after claim**. One can return stored work and the other needs a person. Save either case as JSON. Reopening the same scenario and taking the same steps reproduces the synthetic history. The file contains no console form and needs no server.

[The runnable example](demo.js) goes further. It starts a loopback server, injects a simulated timeout and late payment match, writes real bytes to a temporary directory, restarts the server on the same SQLite file and checks the recovered bytes. It also tries a second work claim. [Read the failure report](CASE.md).

## Run the local service

From `recovery/`, run `init` once. Use `npm start` on each subsequent launch.

```sh
node cli.js init
npm start
```

Initialization refuses to overwrite existing configuration. It creates `~/.bursar-recovery/config.json` with a disabled policy and three generated local tokens. Set `BURSAR_HOME` to a private directory outside your checkout to isolate another instance. The service uses `127.0.0.1:4317`. Never expose this port publicly.

Open `http://127.0.0.1:4317`, choose **Local cases** and enter only the reader token. You'll get a snapshot of the last 100 cases in creation order, with timestamps and suggested next steps. Credentials aren't saved by the app. Keep downloaded reports private. The lab runs separately and won't populate this list.

For an integration, stop the service and edit the tenant's policy locally. Set the expected lower-case payer, payee, MPP realm and positive decimal-string limit per purchase. Enable it only when those values are correct, then restart. Give each trusted process its own role token via a secret manager. Never give an agent the configuration file. For another tenant use a unique UUID policy key and independent random 32-byte hex tokens bound to that UUID.

## Connect a merchant

Run this inside your trusted Node merchant integration. Supply `BURSAR_MERCHANT` locally. The snippet assumes your application saved the purchase UUID and a SHA-256 digest of the exact order before the first request. Reuse both on every retry. The addresses must be your own configured testnet values.

```js
import { connect } from './client.js'
const merchant = connect(process.env.BURSAR_MERCHANT)
const purchase = await merchant.open({
  key: order.id, requestDigest: order.digest,
  payer: order.payer, payee: order.payee,
  amount: '10000', chain: 42431,
  token: '0x20c0000000000000000000000000000000000000'
})
```

For a direct transfer the case supplies a random 32-byte `memo`. A trusted external payment integration must use the agreed memo and terms. For an existing MPP Tempo charge, instead include `challenge` with the merchant-issued challenge ID at creation. Accept only a fresh challenge your server verified and bound to this order. This supports the standard SDK attribution memo for a single direct transfer. See [supported evidence](DESIGN.md).

When your payment provider reports a transaction, call `await merchant.observe(purchase.id, reference)`. The reference is a lower-case transaction hash or an encoded MPP Payment-Receipt header value. **Never pass an Authorization header, signed credential or private key.** Only the hash is used for a read-only lookup. A timeout leaves the outcome unknown. Repeat the lookup with the same reference. Never initiate a new payment on that basis.

After a match, dispatch the case ID to a trusted worker:

```js
import { connect, fulfill, recover } from './client.js'
const worker = connect(process.env.BURSAR_WORKER)
await fulfill(worker, id, produceBytes, saveBytes)
// Later, in the authenticated merchant handler
const output = await recover(merchant, id, loadBytes)
```

`produceBytes(order)` must check the stored request digest against your application record and return a Uint8Array. `saveBytes(caseId, bytes)` must persist it and return an opaque UUID. `loadBytes(caseId, uuid)` must enforce your own tenant and buyer access controls and return those bytes. Bursar checks the digest on recovery. Missing or altered bytes require investigation. The digest alone cannot establish delivery.

### HTTP contract

Use `Authorization: Bearer <role token>` and `Content-Type: application/json` for POST. Case IDs and logical keys are distinct UUIDs. All paths below are relative to the local service.

| Method and path | Role | Body or behavior |
| --- | --- | --- |
| GET /cases or /cases/:id | Any tenant member | List summaries or inspect one. Reader gets status history only. |
| POST /cases | Merchant | Order above. Same key and terms return the original record. |
| POST /cases/:id/observe | Merchant | `{"reference":"…"}`. Repeat the same hash for an unknown outcome. |
| POST /cases/:id/timeout or /revoked | Merchant | `{}` records uncertainty or withdraws permission before work starts. |
| POST /cases/:id/claim | Worker | `{}` returns the single admission token in `attempt`. |
| POST /cases/:id/stored | Worker | `attempt`, `result` UUID and lower-case SHA-256 `digest`. |
| POST /cases/:id/uncertain | Worker | `{}` after an ambiguous effect. Never retry automatically. |
| POST /cases/:id/missing | Merchant | `{}` when paid work was never claimed. |
| POST /cases/:id/refund_requested | Merchant | `{}` from review. Records a request only. |

The SDK exposes these event posts as `client.act(id, event, body)`. A denied policy is a recorded state, even on HTTP 200. Check the state. A 409 means the terms, transaction binding or transition conflicts. Reload the case. A 401 or 403 means check credentials or permissions. A 404 can mean the case belongs to a different tenant.

## CLI and MCP diagnostics

Provide only `BURSAR_READER` to the diagnostic process. With the server running:

```sh
node cli.js list
node cli.js show YOUR_CASE_UUID
node cli.js mcp
```

For an MCP client configure stdio with command `node`, arguments `["/absolute/path/to/recovery/cli.js", "mcp"]` and the reader token in its private environment. Call `purchase_status` with `{}` or `{"id":"<case UUID>"}`. The tool can only read status, timestamps and suggested actions. It cannot admit work or move funds.

## Protocol examples

- **Tempo / MPP**. Run `node moderato.js` in this source checkout for a local 402 preflight only. The [live experiment](moderato.js) is excluded from the npm tarball. Passing `--testnet` explicitly requests free faucet funds and signs a new testnet payment. Read the [safety notes and measurements](CASE.md) before doing that. The local service never loads this script.
- **x402 v2**. Run `node --test test/x402.js` to exercise the [identifier adapter](x402.js) with the official exact EVM client and resource server. It returns only an authorization correlation result. This unit test uses synthetic contract reads. For actual local settlement and a balance check, run the separate [Anvil exercise](local-evm/README.md). Neither test settles on a public EVM chain or admits production work.

## Verify the evidence

- `node mpp-proof.js` checks the payment events from both lost-response runs over public RPC without a wallet. This cannot reconstruct the merchant's work history.

- `npm test` runs offline tests, including an actual stdio MCP client and service on port 4317. Stop the local service first.
- `python test/ui.py` runs optional browser checks with Python Playwright and Chromium. Set `CHROMIUM` for a custom executable.
- `npm run proof` uses public Moderato RPC and the [historical self-transfer](https://github.com/theweb3wizard/Bursar/pull/7). A network proxy may require `node --use-env-proxy proof.js`. There is no signing. Historical data may disappear after a testnet reset.

[Design and threat model](DESIGN.md) · [Release checklist](RELEASE.md) · [MIT license](LICENSE)

I'm [Khalid Murtala Abdullahi](https://www.theweb3wizard.xyz/), Khalid | The Web3 Wizard. Find my work on [GitHub](https://github.com/theweb3wizard) or [LinkedIn](https://www.linkedin.com/in/theweb3wizard00). If you're deciding how your paid API should handle a lost response, here's [how I can help](https://www.theweb3wizard.xyz/services).
