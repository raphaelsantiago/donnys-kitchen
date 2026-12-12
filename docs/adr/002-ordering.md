# 002 Price on the server and separate payment from fulfilment

Represent INR as integer paise and snapshot item names and prices at checkout. Compute totals server-side from item IDs and quantities. A checkout request key makes a repeated submission return the same order during the local process lifetime. The order can advance only one stage at a time, and simultaneous attempts to advance from the same stage return a conflict after the first succeeds.

Local orders carry a simulated payment marker. A production payment integration will require independently verified provider events, durable idempotency and reconciliation before it can confirm a paid order. The order completion action distinguishes collection from dispatch in the local UI.

The AWS preview retains server-priced sample orders and idempotency records in DynamoDB. Transactions persist checkout and its request key together, apply version checks to staff updates, and record staff activity atomically. A customer can fetch only a specific order using its opaque tracking reference. Preview checkout, deposits, reconciliation and refunds are simulated.

The first production release accepts requests for manual UPI payment. Checkout creates an order awaiting payment. Staff verify the exact receipt in the restaurant's own payment account before confirming it in Owner View. An Admin records any delivery quote before payment confirmation, and a paid delivery order requires a Porter tracking link before dispatch. Provider webhooks and automated reconciliation remain outside this release.
