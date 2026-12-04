# Standby for Overnight GPU Overflow

**December 2, 2026 · Pre-event planning spec · ETHGlobal Agentic Markets**

A fictional AI inference company processes product images for online merchants and delivers classifications, quality checks, and catalog tags by **6:00 a.m. ET**. Its own GPUs handle most nights. When more images than expected need a slower second pass, the company can rent extra GPU workers to finish on time.

The operations agent learns whether those workers are needed at a **7:10 p.m. ET checkpoint**. The preapproved overflow plan requires **$12,000 in vendor credits**, and the company already has **$2,000**. At an assumed rate of **$1 in simulated vendor credit per USDC**, treasury may need an exact **10,000 USDC top-up**.

Treasury can source USDC in the afternoon, but its approved pool may have less qualifying depth by evening. Converting early every time would leave the company holding excess USDC or paying to convert it back on nights when its own GPUs are enough. Standby lets treasury secure **execution capacity for exactly 10,000 USDC** while it waits for the checkpoint.

## How the workflow runs

| Stage                                    | What happens                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **3:10 p.m. ET — Secure capacity**       | The operations agent forecasts possible overflow and requests a commitment. The authorized establishment signer admits it for **10,000 USDC**. The Uniswap v4 hook begins protecting that execution capacity in the shared pool, and the company keeps holding its treasury asset. The demo models no commitment premium.    |
| **7:10 p.m. ET — Evaluate the workload** | The agent uses the remaining image count, observed reprocessing rate, and measured throughput to estimate whether the internal GPUs can finish by **6:00 a.m.**                                                                                                                                                              |
| **Internal GPUs are enough**             | The agent stays with the internal plan and makes no top-up. The commitment can expire unused at **8:00 p.m. ET**, when it stops counting toward the pool’s backing obligation. Expiry delivers no USDC and records no fulfillment.                                                                                           |
| **Overflow is needed**                   | The agent checks GPU availability, verifies that the shortfall still matches the approved amount, and checks that there’s enough time for vendor crediting, GPU provisioning, and processing before the delivery deadline.                                                                                                   |
| **Exercise, pay, and dispatch**          | The authorized treasury executor exercises under the preapproved policy. On success, the treasury wallet receives exactly **10,000 USDC** within the approved input cap and sends a separate exact-amount transfer to the vendor’s deposit address. The agent waits for vendor credit before dispatching the overflow batch. |

The exercise window runs from **7:00 p.m. until 8:00 p.m. ET**, excluding 8:00 p.m. At the 7:10 p.m. checkpoint, the treasury executor has **50 minutes left to exercise**. The 6:00 a.m. delivery deadline is a separate constraint.

The workflow runs automatically under preapproved policy. The operations agent decides whether more compute is needed, and the treasury executor checks whether the proposed payment is authorized. If the shortfall changes or the deposit details don’t match the approved intent, the TypeScript workflow holds the payment and alerts the operator. If the actual swap input exceeds the cap supplied in the exercise transaction, the router reverts on-chain and the workflow alerts the operator.

## Demo acceptance criteria

Both CLI runs start from equivalent pool conditions and submit the same two attempted market trades in the same order.

| Run                 | Expected outcome                                                                                                                                                                                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Spot funding**    | The first and second trades both go through. At the checkpoint, the approved pool is expected to have insufficient qualifying depth for the full top-up. The CLI reports the measured execution capacity and the spot router’s observed outcome.                                                                                                  |
| **Standby funding** | The hook allows the **first trade** because it preserves backing. It rejects the **second trade** because it would leave the commitment underbacked. Treasury exercises within the approved input cap and receives the full top-up. The CLI shows **Standby fulfilled → vendor transfer confirmed → simulated vendor credit → batch dispatched**. |

Thursday’s first implementation milestone after the **noon ET kickoff** is the headless funding comparison. Freeze the measured fixture values at the **6:00 p.m. ET** cutoff. If needed, reduce the vendor simulator to an exact-amount deposit intent and a delayed credit acknowledgment.

Friday’s deliverable is two reproducible CLI runs and a recording, supported by focused over-cap and restart checks. The workflow can choose to stay internal. Demonstrating the unused commitment expiring on-chain is Saturday’s first stretch item.

## Demo assumptions and trust boundary

The buyer and amounts are illustrative. The local-chain demo uses **MockUSTB** as the treasury asset and **MockUSDC** for settlement. Exercise and the separate deposit transfer are real transactions on that chain. Vendor crediting and GPU provisioning are simulated. The exact-amount deposit is modeled on GPU.ai’s documented workflow. [GPU.ai stablecoin deposits](https://install.gpu.ai/docs/guides/stablecoin-deposits)

The existing router enforces the supplied input cap on-chain. The new TypeScript policy supplies the approved cap and applies the vendor, amount, and single-payment controls off-chain. An authorized treasury signer acting outside the service can bypass those application controls. Actual input cost can vary. Commitment pricing and LP compensation are outside the demo scope.

> **The agent secures the capacity to fund extra GPUs in the afternoon, then spends only if the evening checkpoint shows they’re needed.**
