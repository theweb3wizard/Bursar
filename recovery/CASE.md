# Same timeout, two recovery decisions

I wanted to see what would happen if I threw away the successful response and restarted the merchant. If the buyer has to pay again to retrieve a report the merchant already saved, something is missing from the integration.

## Reproduce locally

Run `npm ci --ignore-scripts`, then `npm run demo` in this directory. [The example](demo.js) creates temporary role tokens, a SQLite database and a file-backed result store. The network lookup is a test double. It returns a timeout first and a match on the next observation. No transfer takes place.

| Evidence | Decision |
| --- | --- |
| Original transaction lookup times out | State is unknown. Recheck the original reference. |
| The same reference matches late | Admit a single worker. |
| Worker persists the bytes and completion record | Ignore the successful reply and stop the HTTP service. |
| Service restarts with the original database | Reopen the same logical purchase and retrieve the original bytes. |
| Storage returns modified bytes | Reject the result. A hash catches a change, but cannot recover deleted content. |
| Another worker tries to claim the purchase | HTTP 409. The original work stays recorded. |

This exercises an ignored response after commit, not an actual packet drop. The temporary files are removed after the run.

## What if the worker crashed earlier?

Run `node standalone.js`, open the generated file and choose **Crash after claim**. Step through the transfer, admission and worker crash. Save the JSON. It should show one claim, no stored result and a review decision. Requesting refund review simply records the request. Compare it with **Lost response**, which ends with the original result reference.

The [tests](test/cases.js) also race two SQLite connections on separate threads. One sees admission and the other gets a conflict. That protects the local work boundary. A worker that creates two external orders during a single admission can still cause two effects. Pass your purchase key to providers with their own idempotency support.

## What was checked against Tempo?

`npm run proof` reads the original [PR #7 self-transfer](https://github.com/theweb3wizard/Bursar/pull/7) and compares it with independently recorded registry terms in [proof.js](proof.js). It returned `matched` for 10,000 units and `mismatch` for 10,001. The registry entry came after the payment. It was a testnet self-transfer with a direct memo, not an MPP charge or a customer purchase.

The MPP test uses the official SDK to encode a synthetic receipt and attribution memo. The suite rejects a different challenge and realm. A full live MPP checkout, external wallet flow and production delivery remain unverified.
