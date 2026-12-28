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

## A paid MPP request with a real socket failure

In a separate experiment I used mppx 0.24.3 on both sides of a loopback API. The task was small enough to check by hand. Take 17, 31 and 42 and return the count and mean. The expected response bytes were `{"count":3,"mean":30}`.

A fresh buyer wallet used the free Moderato faucet. The API returned an HTTP 402 challenge for exactly 10,000 units of test pathUSD on chain 42431. The buyer made one push payment. The merchant verified the credential and Bursar checked the transaction against the payer, recipient, challenge binding and amount. After the worker saved the result, the merchant destroyed the response socket.

I stopped and reopened the Bursar HTTP service on the same SQLite database. The MPP merchant stayed up. I sent two concurrent requests with the original credential. The SDK's native receipt recovery let one retry through. The other received 402. The successful request loaded the original report through the merchant's stored result record. It didn't run the calculation again.

| Measurement | Observed |
| --- | --- |
| [Moderato transaction](https://explore.testnet.tempo.xyz/tx/0xb20f0870f918ac5c618d12a085bfd5b0eabd15e103458033db54fb9b6f8dd070) | Block 51,269,032 |
| Buyer balance decrease including fee | 10,178 base units |
| Merchant balance increase | 10,000 base units |
| Additional buyer debit across retries | 0 |
| Worker executions | 1 |
| SHA-256 of recovered response | `860af64093ebf90ee436a3c294db554bb2325cb968ead67e29223e6a823d730c` |

Run `node --use-env-proxy mpp-proof.js` to verify the original public transfer and realm attribution without making a payment. The balance comparisons, socket failure, challenge ID match, execution count and byte comparisons are measurements from the [test harness](moderato.js). The blockchain cannot prove those details. This was an owned test API, with no external customer or production funds.

### Does it survive a new MPP processor?

I repeated the experiment with a different disposable wallet and a fresh [payment at block 51,270,104](https://explore.testnet.tempo.xyz/tx/0x0013226fdc90fa5a79533b63dc6b50893ed0f678e873b8fd600d0b20fcd98995). This time I used the SDK's `Store.sqlite(new DatabaseSync(...))`. I closed both database handles, recreated the MPP processor with the same server secret and restarted the Bursar HTTP service. The same Node process kept the buyer credential and server secret in memory. This was a component restart, not a machine reboot.

The merchant received 10,000 test units. The buyer spent 10,178 including fees. The two concurrent retries returned 200 and 402. The balance stayed unchanged across retries and the calculation ran once. The recovered SHA-256 matched the first experiment. The current harness reproduces this second variant. The [original experiment](https://github.com/theweb3wizard/Bursar/blob/7cb8e4c3db4fa8990ee69afe323685bc9e0a556d/recovery/moderato.js) remains pinned for comparison.

### Separate local x402 settlement

On [an ephemeral Anvil chain](local-evm/README.md), the official x402 EVM facilitator verified a disposable buyer's authorization and settled 10,000 local fixture units. The recipient started at zero. Its balance reached 10,000 and stayed there after the original authorization failed re-verification. The token was a local test contract. This exercise does not establish public-chain x402 settlement or delivery recovery through x402.

### Reproduce with a new test payment

In a source checkout with the dependencies installed, run `node --use-env-proxy moderato.js` first. It checks the challenge and local policy without funding. Only if you intend to send a fresh testnet payment, use `node --use-env-proxy moderato.js --testnet`. The proxy flag is only needed on networks that require a trusted local proxy.

The script accepts no wallet key or custom RPC URL. It creates disposable accounts in memory, uses test-only tokens and discards the temporary merchant directory. The faucet and RPC must be available. If a run stops after the push, assume it may have paid. Do not automatically run it again. Every new invocation is a separate experiment. This harness tests the specific push-charge path and a local service restart. It does not guarantee recovery for other MPP modes or external effects.
