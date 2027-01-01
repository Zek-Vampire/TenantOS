# Subscription payment confirmation · proposed design

**Decision pending.** No new operation, secret delivery, payment confirmation or entitlement change is implemented. Keep live billing disabled. This design targets the current stripe-node 23.4.0 installation and its bundled 2026-12-16.endive API version. Official sources below were reviewed on 2027-01-01 UTC.

## Existing behavior and gap

M2 creates a single server-selected recurring subscription with payment_behavior set to default_incomplete. The account service checks the mapped customer and Stripe metadata, uses a durable reservation and projects a Subscription. Its paymentMethod field is always null. The hosted billing portal is separate. There is no custom action for paying the first invoice or confirming a SetupIntent.

For automatic collection, a first invoice requiring payment can leave the subscription incomplete. Under the [Stripe creation contract](https://docs.stripe.com/api/subscriptions/create) and [subscription lifecycle](https://docs.stripe.com/billing/subscriptions/overview), failure to complete the initial payment within roughly 23 hours can void that invoice and leave the subscription incomplete_expired. This deadline belongs to Stripe and is independent of M2's 23-hour idempotent replay cutoff. A zero initial invoice, credit, trial or usage billed in arrears can mean no immediate payment. Active status alone does not establish that a specific invoice was paid.

M2 currently verifies five customer.subscription event types. Signed invoice, checkout and intent events are ignored. Current Stripe reads can refresh the account snapshot. No current result proves that future off-session collection is ready. Keep the existing public [service contract](BILLING_SERVICE_CONTRACT.md) unchanged.

## Alternatives

| Question | A · Stripe-hosted Checkout | B · Stripe Payment Element with direct subscriptions |
|---|---|---|
| Creation | Replace direct subscription creation for new purchases with one subscription-mode Checkout Session | Retain M2's customer and subscription reservation flow |
| Browser | Redirect to a verified Stripe-hosted URL. No payment secret in the application response | Mount Stripe.js Elements and confirm only the authorized current intent |
| Main cost | New session persistence, subscription adoption and return handling | Secret handling, payment UI, authentication challenges and recovery |
| Existing incomplete subscription | A fresh Checkout subscription could double-book it. Reconcile or resolve the original first | Resume the original invoice or pending setup using its current Stripe state |
| Initial amount zero | Configure future payment collection and verify the resulting method | Handle pending setup independently of the invoice payment |
| Fit | Prefer if the team wants a fully hosted purchase experience | Recommended for the current direct-subscription architecture |

### A · Hosted Checkout

After billing.update, active tenant validation and customer ownership checks, reserve one checkout attempt. Use [checkout.sessions.create](https://docs.stripe.com/api/checkout/sessions/create) with mode subscription, the verified existing customer, server-selected Price, server-owned correlation metadata on the session and subscription_data, and allowlisted absolute success and cancel URLs. Omit quantity for a metered item. Validate mode, customer and hosted HTTPS destination before returning only a short-lived redirect URL. Disable automatic promotions, alternative prices and unapproved currencies. Keep the public API independent of session IDs.

Persist the session ID and expiration internally. On retry retrieve and reuse the current open session. If completed or asynchronous payment is pending, reconcile it before offering a replacement. A cancel redirect does not close a session. On abandonment verify expiration or [expire the open session](https://docs.stripe.com/api/checkout/sessions/expire) and ensure there is no resulting subscription before a fresh generation. Never run the direct create path in parallel.

Process checkout.session.completed, checkout.session.expired and applicable async_payment_succeeded or async_payment_failed notifications. Validate the reservation against the retrieved session and customer, then verify the resulting subscription, tenant metadata and item before binding it. The current webhook code requires an existing local subscription reference, so this option needs a dedicated adoption step. An early subscription event must retry while that binding is pending. See [Stripe's Checkout subscription guide](https://docs.stripe.com/billing/subscriptions/build-subscriptions?payment-ui=checkout&ui=stripe-hosted&platform=web).

### B · Recommended Payment Element design

Preserve the existing subscribe response. **Proposed only**, add POST /api/v1/billing/payment-action with an empty JSON body, verified tenant and authenticated billing.update principal. M1 should check the tenant origin, rate-limit, reject query and body fields, and send Cache-Control no-store. The proposed M2 method paymentAction({principal}) would select the tenant's current subscription internally. No browser-provided customer, tenant, subscription, invoice, amount, currency, Price, payment method or destination.

Proposed success data, inside the standard success envelope, would be one of the following mutually exclusive variants.

```ts
type PaymentAction =
  | { kind: 'confirm_payment' | 'confirm_setup', clientSecret: string, returnUrl: string }
  | { kind: 'pending' | 'no_action' | 'expired' }
```

1. Resolve through the active master assignment. Check local customer, subscription, mode, metadata, allowed Price, expected currency and account revision. Retrieve the existing subscription with latest_invoice.confirmation_secret and pending_setup_intent expanded. Verify the invoice's customer and parent.subscription_details.subscription against the current binding. Reject unrelated or superseded objects. Never select a client-provided invoice.
2. For a payable initial invoice, follow the [Subscriptions API with Elements](https://docs.stripe.com/billing/subscriptions/build-subscriptions?api-integration=paymentintents&payment-ui=elements). Confirm that the expanded invoice secret is for a PaymentIntent. Obtain the intent reference through the invoice payment association if state inspection is needed. Validate ownership, mode, invoice association, currency and collectible amount from Stripe. Never parse the secret to derive an ID. Use the invoice confirmation secret only when confirmation or replacement of a failed payment method is required.
3. For no immediate charge, check [pending_setup_intent](https://docs.stripe.com/billing/subscriptions/deferred-payment). A SetupIntent supports future collection and does not pay an invoice. Validate its customer and state before issuing a setup action. If both payment and setup appear actionable, prioritize the payable invoice and re-read after payment. Configure saving the payment method on the subscription only after approving consent and off-session terms.
4. Return only the selected action after rechecking the binding and access. A finalizing invoice or processing intent returns pending. An already settled invoice with no further action returns no_action. Terminal initial expiry returns expired. Neither pending nor a missing secret implies payment success. Contradictory state requires reconciliation. Preserve existing 400, 401, 403, 404, 409 and 503 error behavior without provider details.
5. M3 initializes Stripe.js with a publishable key and mounts Payment Element. Use [confirmPayment](https://docs.stripe.com/js/payment_intents/confirm_payment) or [confirmSetup](https://docs.stripe.com/js/setup_intents/confirm_setup) with the appropriate Elements instance and fixed return URL. Card details go directly to Stripe. Use redirect-if-required where supported. Keep secrets in short-lived page memory only. Exclude action responses, URLs and query strings from analytics, logs, error capture, shared caches and browser persistence. Strip provider return parameters immediately on a dedicated page without third-party scripts. Never forward them to TenantOS as evidence of payment.
6. After return, refresh the authenticated subscription and action. Use bounded polling with backoff for pending work. A close, refresh, lost response or second tab resumes the same attempt. Do not create a second subscription or mark it paid from a client callback.

The installed SDK declarations expose Subscription.pending_setup_intent, Invoice.confirmation_secret.client_secret, Invoice.parent.subscription_details, Checkout Session creation and default_incomplete. Verify the exact expansion and event payloads in the pinned Stripe sandbox and pin the webhook endpoint API version separately before rollout. No SDK change is currently justified.

## Authoritative reconciliation and recovery

[Stripe subscription webhooks](https://docs.stripe.com/billing/subscriptions/webhooks) should trigger a fresh provider read. M2 must extend event verification and M4's master event allowlist and persistence shapes together. The current repository requires a subscription ID. Some setup and checkout notifications lack one. Resolve a stored operation binding under a verified customer and mode, or quarantine the event. Never insert a fabricated subscription ID or let an unknown intent claim an account.

| Signal | Required processing after verification |
|---|---|
| customer.subscription.created, updated, paused, resumed, deleted | Re-read lifecycle, periods and cancellation. Stop offering actions on terminal or superseded subscriptions. Cancel abandoned pending setup where appropriate. |
| invoice.paid | Verify the exact invoice, subscription and current payment state. Publish the paid invoice fact separately from access policy. Zero-value settlement is possible. |
| invoice.payment_action_required or invoice.payment_failed | Record a recoverable action or failed collection. Resume the existing intent where possible. Re-read on later Stripe retries. |
| invoice.finalization_failed | Block confirmation, alert operators and reconcile the invoice. |
| setup_intent.succeeded, setup_intent.setup_failed, setup_intent.canceled | Correlate the attempt, re-read setup status and record future-payment readiness independently of payment. |
| payment_intent.processing, succeeded or payment_failed | Optional wake-up signals. Verify the linked invoice before updating any paid state. |
| incomplete_expired, canceled, past_due or unpaid | Require an explicit new purchase after terminal expiry. Follow an approved dunning and access policy for outstanding renewals. |

Keep the current signed raw-body boundary and runtime-local event capability. Claim by event ID, verify trusted customer ownership and tenant assignment, bind, fence and renew. Commit the current snapshot and payment state with a tenant receipt, confirm publication and complete the master claim. Preserve replay after a crash between databases. Handle duplicate or reordered events by re-reading Stripe. Never depend on event arrival order or claim a distributed transaction. Do not subscribe the endpoint to new events until their handlers and repository support ship together.

Use per-tenant operation generations with unique open slots, immutable customer, subscription, invoice or session binding, mode, Price, currency and account revision. Persist IDs and status only. Never store secrets or card data. Use a stable provider idempotency key per write and immutable parameter set. Reads and action retrieval should not create new payment objects. On ambiguous writes reuse the same key within M2's safety window. [Stripe can prune keys after 24 hours](https://docs.stripe.com/api/idempotent_requests). After the cutoff reconcile the existing operation before permitting a fresh generation. Distinguish declines from transient failures. Require explicit customer action for retries that need new payment details.

## Approval and rollout

- **M1** owns the protected action boundary, empty validators, origin and cache controls, logging redaction, bounded webhook parser and acknowledgement timing.
- **M2** owns reviewed action projection, Stripe association checks, distinct setup and invoice states, recovery, new handlers and contract tests.
- **M3** owns Stripe.js integration, consent, accessible challenge and retry UI, safe return handling and authenticated state refresh.
- **M4** owns durable operation correlation, unique open attempts, event allowlist and payload validation, fenced receipt publication and restart tests. Existing invoice and payment schemas alone do not implement these operations.

Product and security must approve hosted versus embedded UI, allowed payment methods and currencies, off-session consent, return origins, trial access, dunning, replacement after expiry, data retention and operator intervention. First validate isolated MongoDB recovery. Then use an authorized Stripe sandbox for initial success, authentication, decline, abandoned setup, no initial charge, expiry, asynchronous payment, duplicates, stale events and two-tenant isolation. Test signed delivery and browser refresh end to end. Roll out behind a separate disabled flag to approved test tenants. On rollback block new attempts and secret issuance while continuing reconciliation for outstanding operations. No automatic cancellation or re-creation on rollback.
