# Demo script: Thread & Co. on OctaP (10 minutes)

This script covers **WF-02** (earn points, redeem points at checkout) and the **customer side of WF-03** (claim and use a voucher) from the signed Review 2 commitment (BM04). The store calls OctaP only through the public API and SDKs. The **SDK Inspector** drawer stays open the whole time: it is what the audience watches.

> **Status:** draft written before every feature PR merged. Steps marked *(pending OCT-xxx)* follow that ticket's spec, not shipped code. Refresh the clicks and messages once it merges, then do the two rehearsals (see the end).

## Before the demo

**At least one hour before**
- [ ] Every item of OCT-392 is done on testnet: license, program, budget, API key, webhook endpoint, Google origins, VNPay sandbox merchant, and one ACTIVE **paid** voucher with `perMemberLimit` 1–2.
- [ ] The demo Google account has made **one confirmed earn**. Redeeming at checkout needs confirmed points and the on-chain account that the first earn opens.
- [ ] The demo account holds **no** copy of the limited voucher yet, so the limit case (7d) starts from zero.
- [ ] The 422 budget case (7b) has its setup ready. See the note in that step.

**Ten minutes before**
- [ ] Open the deployed store in a fresh browser window, at 100% zoom with no extensions in view.
- [ ] Open a second tab on the same store for the voucher reuse case (7c).
- [ ] Sign in once, so Google doesn't ask for consent on stage. Then sign out again.
- [ ] Have the VNPay sandbox test card at hand (number, name, date, OTP from the VNPay sandbox docs).
- [ ] Have the backup video open in another window, in case testnet or VNPay is down.

**What to say once, at the start:** "Everything on the right is the store's own log of its OctaP calls. A call starts **PENDING**. OctaP then confirms it on Sui and tells the store by **webhook**, and the row turns **CONFIRMED** without a page reload."

## Timeline

| Time | Step | Workflow |
| --- | --- | --- |
| 0:00 | 1. Sign in | setup |
| 0:45 | 2–3. Buy and pay; the earn goes pending → confirmed | WF-02 |
| 3:00 | 4. Redeem points at checkout | WF-02 |
| 4:30 | 5. Claim and use a voucher | WF-03 |
| 6:30 | 6. Refund an order | WF-02 (reverse) |
| 7:30 | 7. Exception cases | WF-02, WF-03 |
| 9:30 | Wrap-up | |

---

## 1. Sign in (0:00–0:45)

**Click:**
1. Click **SDK Inspector** at the bottom right. Leave the drawer open; the store stays clickable beside it.
2. Click **Sign in with Google** in the header and choose the demo account.

**The store shows:**
- the points balance chip in the header;
- the transaction history on `/account`.

**The Inspector shows:**
- `verifyCustomer` · **CONFIRMED**.

**Say:**
- "The store has no user table. Its server checks the Google token with `verifyCustomer`, and OctaP's `memberId` is the customer."
- "The API key never reaches the browser."

## 2. Buy and pay (0:45–2:00)

**Click:**
1. Add two products to the cart, for example the **Linen Camp Shirt** and the **Heavyweight Tee**.
2. Open the cart and click **Checkout**.
3. Place the order, then click **Pay** on the order page.
   - With `PAYMENT_PROVIDER=mock`, the order is paid at once.
   - With `PAYMENT_PROVIDER=vnpay` *(pending OCT-388)*:
     1. Pay with the sandbox test card on VNPay's page.
     2. Enter the OTP.
     3. VNPay sends you back to the order page.

**The store shows:**
- order timeline: **Order placed → Paid → Points pending** (with the estimate).

**The Inspector shows:**
- `earnPoints` · key `earn-<orderId>` · **PENDING**;
- under it, the webhook `credits.earned`.

**Say:**
- "The store earns only once the payment is confirmed. With VNPay, that's the server-to-server IPN, not the page the browser returns to."
- "The earn is on the amount actually paid."
- "Prices come from the store's database. A price sent by the browser is ignored."

## 3. The earn is confirmed (2:00–3:00)

**Wait** a few seconds on the order page. Don't reload.

**The store shows:**
- order timeline: **Points confirmed** with the final points;
- the header balance goes up.

**The Inspector shows:**
- the `earnPoints` row turns **CONFIRMED**;
- `credits.earn.confirmed` appears under it, with its delay (for example `+4.2s`);
- expanding the row shows the `blockchainDigest` in the webhook data.

**Say:**
- "PENDING means accepted by OctaP and on its way to the chain. CONFIRMED means it's on Sui."
- "The points become spendable only now."

## 4. Redeem points at checkout (3:00–4:30) *(pending OCT-389)*

**Click:**
1. Add a product and check out.
2. Move the **Use points** slider. It is capped by the confirmed balance and by the order total.
3. Confirm, then approve the spend in the signing prompt.
4. Pay the rest.

**The store shows:**
- the order shows the discount and the reduced amount to pay.

**The Inspector shows:**
- `reservePosRedemption` · key `redeem-<orderId>-1`;
- `finalizePosRedemption`;
- the webhook `credits.redemption.confirmed`, after which the rows turn **CONFIRMED**;
- then a new `earnPoints` on the reduced amount paid.

**Say:**
- "The merchant's API key can't spend a customer's points. The customer signs the spend on their own device."
- "The value of a point is a store setting (`POINT_VALUE_MINOR`); OctaP doesn't set it."

## 5. Claim and use a voucher (4:30–6:30) *(pending OCT-390, PR #5)*

**Claim:**
1. Open **Rewards** in the header.
2. Click **Claim** on the paid voucher, and approve the signing prompt.
3. The button moves through **Reserving… → Signing… → Confirming on-chain…**.

- **The Inspector shows:**
  - `claimVoucher` · **RESERVED**;
  - after the webhook `credits.redemption.confirmed`, it turns **AVAILABLE**.
- **The store shows:**
  - the voucher in **My vouchers**.

**Use:**
1. In **My vouchers**, click **Use**.
2. Check the voucher named in the dialog, then approve the signing prompt.

- **The Inspector shows:**
  - `prepareVoucherUse / finalizeVoucherUse` · **AVAILABLE**;
  - after the webhook `voucher.redeemed`, it turns **REDEEMED**;
  - the claim row turns REDEEMED too.

**Say:**
- "The voucher is an object the customer owns on Sui."
- "Spending points and using the voucher are both signed by the customer, and the chain marks it used. Each voucher works once."

## 6. Refund an order (6:30–7:30) *(pending OCT-391)*

**Before:** prepare a second paid order, placed in step 2's flow just before this step, so its earn is still **PENDING**.

**Click:**
1. On that order, click **Refund order** while its points are still pending.
   - **The store says:** to try again once the points are confirmed.
   - **The Inspector shows:** `reverseTransaction` · key `refund-<orderId>` · **FAILED**.
   - Nothing was reversed.
2. Wait for the order's earn to turn CONFIRMED, then click **Refund order** again.
   - **The Inspector shows:**
     - the same `refund-<orderId>` row turns **CONFIRMED**;
     - the webhook `credits.reversed` arrives;
     - the order's `earnPoints` row turns **REVERSED**.
   - **The store shows:** the order is `refunded`, and the header balance drops.
3. Click **Refund order** a third time.
   - It changes nothing: same key, one reversal.

**Say:**
- "A refund reverses the points in OctaP's ledger and on Sui."
- "The same key means a refund can be retried safely but is never applied twice."
- "The money refund itself is VNPay's job and is out of scope here."

## 7. Exception cases (7:30–9:30)

### 7a. Double click on Pay

**Click:**
1. Place an order.
2. Double-click **Pay** quickly. Or open the order in two tabs and press Pay in both.

**Expected:**
- **The store shows:** the order is paid once.
- **The Inspector shows:** exactly **one** `earnPoints` row with key `earn-<orderId>`.

**Say:**
- "Every OctaP write carries an idempotency key derived from the order. A retry returns the original result instead of earning twice."

### 7b. Budget exhausted (422)

**Expected:**
- **The store shows:**
  - the order stays **paid**;
  - "The program's points budget is used up; the order is paid but no points were earned", with a retry offered.
- **The Inspector shows:**
  - `earnPoints` · **FAILED**;
  - its error is `statusCode: 422`.

**Setup note (open):** the demo budget must be large for steps 2–6 but used up for this case. Choose one before the rehearsal:
- show it on a second, nearly empty demo organization;
- run it last, with an order large enough to exceed what's left;
- or open a rehearsal order that already failed and expand its row in the Inspector.

**Say:**
- "OctaP never issues points beyond the budget the Owner funded."
- "The store's payment is unaffected."

### 7c. Using a voucher twice *(pending OCT-390)*

**Click:**
1. Open **My vouchers** in two tabs on the same voucher, before using it.
2. Use it in tab 1.
3. Then press **Use** in tab 2.

**Expected:**
- **The store shows:** "This voucher was already used. Each voucher works once."
- **The Inspector shows:** no second redemption on-chain.

### 7d. Per-member limit *(pending OCT-390)*

**Click:**
1. Claim the limited voucher until you hold `perMemberLimit` copies. The card shows "Limit N per member · you have N".
2. Press **Claim** once more.

**Expected:**
- **The store shows:** "You already hold the most of this voucher one member can have (N)…".
- **The Inspector shows:** the extra `claimVoucher` row's error is OctaP's 409.

**Say:**
- "The rule lives in OctaP, not in the store's UI. The button stays clickable on purpose to show OctaP refusing."

## Wrap-up (9:30–10:00)

- Scroll the Inspector top to bottom. Every call has a method, an idempotency key and a status, and each status was settled by a signed webhook.
- **Say:**
  - "The store used only the public SDKs."
  - "Customer spends are always signed by the customer."
  - "Webhooks are verified, stored once, and only ever move a status forward."

## If something goes wrong on stage

- **A row stays PENDING for more than about 30 seconds:** the chain or the webhook is slow.
  - Keep going with the next step. The row will turn when the webhook arrives, or the order page's own check will catch it.
  - If it still hasn't turned by the wrap-up, show it in the backup video.
- **Sign-in fails:** check that the deployed origin is allowed on OctaP's Google client (OCT-392). Switch to the backup video.
- **VNPay is down:** switch to `PAYMENT_PROVIDER=mock` (a redeploy) or use the backup video. The OctaP side of the demo is the same.

## Rehearsals and backup video (TODO, OCT-393)

- [ ] Refresh steps 2 and 4–7 once OCT-387, OCT-388, OCT-389, OCT-390 and OCT-391 have merged.
- [ ] Dry run 1 on the deployed URL, with no manual fixes. Note the timings.
- [ ] Dry run 2 on the deployed URL, with no manual fixes.
- [ ] Record the backup video of a full run.
