# Demo script: Thread & Co. on OctaP (10 minutes)

This script covers **WF-02** (earn points, redeem points at checkout) and the **customer side of WF-03** (claim and use a voucher) from the signed Review 2 commitment (BM04). The store calls OctaP only through the public API and SDKs. The **SDK Inspector** drawer stays open the whole time: it is what the audience watches.

> **Status:** every step matches the merged code (OCT-385 to OCT-391). What's left is the live setup (OCT-392) and the two rehearsals (see the end).

## Before the demo

**At least one hour before**
- [ ] Every item of OCT-392 is done on testnet: license, program, budget, API key, webhook endpoint, sign-in origins, VNPay sandbox merchant, and one ACTIVE **paid** voucher with `perMemberLimit` 1–2.
- [ ] The demo Google account has made **one confirmed earn**. Redeeming at checkout needs confirmed points and the on-chain account that the first earn opens.
- [ ] The demo account holds **no** copy of the limited voucher yet, so the limit case (7d) starts from zero.
- [ ] The 422 budget case (7b) has its setup ready. By default, that means a rehearsal order whose earn already failed with 422. See the note in that step.

**Ten minutes before**
- [ ] Open the deployed store in a fresh browser window, at 100% zoom with no extensions in view.
- [ ] Open a second tab on the store for the voucher reuse case (7c). Sign in there too, since the session is per tab.
- [ ] Sign in once, so Google doesn't ask for consent on stage, and allow pop-ups for the store. Then sign out again.
- [ ] Have the VNPay sandbox test card at hand: its bank, number, cardholder name, issue date and OTP, from VNPay's sandbox test-card page. Pay one order with it during setup.
- [ ] Check that the deployed store runs with `PAYMENT_PROVIDER=vnpay`, and that the VNPay merchant's IPN URL points at the deployed `/api/payments/vnpay/ipn`.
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
1. Open the store with `?inspector=1` once (it stays on for the browser session), then click **SDK Inspector** at the bottom right. Leave the drawer open; the store stays clickable beside it.
2. Click **Sign in** in the header. OctaP's sign-in page opens in a popup; choose the demo account.

**The store shows:**
- the points balance chip in the header;
- the transaction history on `/account`.

**The Inspector shows:**
- `verifyCustomer` · **CONFIRMED**.

**Say:**
- "The store has no user table. The page never sees a Google token: OctaP hands it a customer token for this store only, the server checks it with `verifyCustomer`, and OctaP's `memberId` is the customer."
- "The API key never reaches the browser."

## 2. Buy and pay (0:45–2:00)

**Click:**
1. Open two products, for example **Áo sơ mi linen cổ Cuba** and **Áo thun cotton dày**. On each, pick a colour and a size, then click **Add to cart**.
2. Open the cart in the header and click **Checkout**.
3. Fill in the recipient, a Vietnamese phone number and the address. The summary adds the flat **30.000 ₫ shipping** fee, which earns no points.
4. Click **Place order**. The store opens the order page.
5. Click **Pay 688.000 ₫** (the label shows the total with shipping).
   - With `PAYMENT_PROVIDER=vnpay` (the demo setting):
     1. The browser goes to VNPay's sandbox page. The order shows **Payment in progress** meanwhile.
     2. Pay with the sandbox test card and enter its OTP.
     3. VNPay sends you back to **Payment received**: "Your order is confirmed once VNPay notifies the store, and your points are earned then."
     4. Click **View your order**, then reopen **SDK Inspector**, which closes on the page change.
   - With `PAYMENT_PROVIDER=mock` (the fallback), the order is paid at once and you stay on the order page.

**The store shows:**
- the order page's **Progress** card: **Order placed → Paid → Points pending**, with "About N points" under it.
- With VNPay, **Paid** appears only once VNPay's IPN has reached the store, usually within a few seconds.

**The Inspector shows:**
- `earnPoints` · key `earn-<orderId>` · **PENDING**;
- under it, the webhook `credits.earned`.

**Say:**
- "The store earns only once the payment is confirmed. With VNPay, that's the signed server-to-server IPN. The return page only shows the result: anyone can open that URL, so it never pays or earns."
- "The earn is on the amount actually paid."
- "Prices come from the store's database. A price sent by the browser is ignored."

## 3. The earn is confirmed (2:00–3:00)

**Wait** a few seconds on the order page. Don't reload; the page and the Inspector both refresh every 3 seconds.

**The store shows:**
- **Progress**: **Points confirmed**, with the final points;
- the header balance chip goes up.

**The Inspector shows:**
- the `earnPoints` row turns **CONFIRMED**;
- `credits.earn.confirmed` appears under it, with its delay (for example `+4.2s`);
- expanding the row shows the `blockchainDigest` in the webhook data.

**Say:**
- "PENDING means accepted by OctaP and on its way to the chain. CONFIRMED means it's on Sui."
- "The points become spendable only now."

## 4. Redeem points at checkout (3:00–4:30)

**Needs:** the member already has **confirmed** points and an on-chain points account. The first earn opens the account, which is why "Before the demo" asks for a purchase an hour early. Without it, the panel says **No points account yet**.

**Click:**
1. Add a product, check out, and place the order.
2. On the order page, the **Use points** panel sits above Pay. It shows "N pts available · 1 pt = …".
   - Move the slider. It is capped by the confirmed balance and by what the subtotal needs.
3. Click **Use N points**. The panel asks you to **Approve spending N points for X off this order**.
4. Click **Approve** (it shows **Approving…**), and approve on the device.
5. The order shows the discount and the lower amount to pay. Pay the rest as in step 2.
   - If the points cover the whole total, there is nothing to pay: the store marks the order paid at once without VNPay, and there is no earn.

**The store shows:**
- the discount and the reduced total on the order;
- while an approval is still being checked: "Checking your points approval… Payment waits until it is confirmed." Pay is refused until it settles, so the total can't change after payment.

**The Inspector shows:**
- `reservePosRedemption` · key `redeem-<orderId>-1`. It turns **CONFIRMED** once the spend lands;
- `finalizePosRedemption` · key `redeem-<orderId>-1:finalize-1`;
- the webhook `credits.redemption.confirmed`;
- after paying the rest, a new `earnPoints` on the reduced amount (`earn-<orderId>`).

**If you want to show a refusal:** click **Cancel** instead of Approve. The panel says **No points were spent**, and the held points return within 30 minutes. Choosing a different amount afterwards uses `redeem-<orderId>-2`.

**Say:**
- "The merchant's API key can't spend a customer's points. The customer signs the spend on their own device."
- "The value of a point is a store setting (`POINT_VALUE_MINOR`); OctaP doesn't set it."
- "Points are earned only on the money actually paid."

## 5. Claim and use a voucher (4:30–6:30)

**Claim:**
1. Open **Rewards** in the header.
2. Click **Claim** on the paid voucher, and approve the signing prompt.
3. The button moves through **Reserving… → Signing… → Confirming on-chain…**.

- **The Inspector shows:**
  - `claimVoucher` · key `claim-<memberId>-<voucherId>-1` · **RESERVED**;
  - after the webhook `credits.redemption.confirmed`, it turns **AVAILABLE**.
- **The store shows:**
  - in **My vouchers** (below the catalog, and on `/account`), the voucher moves from **Confirming** to **Ready to use**;
  - the card reads "Limit N per member · you have 1".

**Use it at checkout:**
1. Add a product, check out and place the order.
2. On the order page, the **Use a voucher** panel lists your vouchers with what each takes off this order. Click the voucher.
3. The order shows **Voucher (…) · used when you pay** and the lower total. Nothing is signed yet: **Remove** takes it off again.
4. Click **Pay**. The button moves through **Using your voucher… → Confirming voucher on-chain… → Paying…**, then pays as in step 2.

- **The Inspector shows:**
  - nothing when the voucher is chosen;
  - on Pay, `prepareVoucherUse / finalizeVoucherUse` · key `use-<serialCode>-1`, which turns **REDEEMED** (webhook `voucher.redeemed`); the claim row turns REDEEMED too;
  - then `earnPoints` on the goods after the voucher (`earn-<orderId>`).
- **The store shows:**
  - the voucher line on the paid order;
  - **Used** with the date, in My vouchers.

**Say:**
- "The voucher is an object the customer owns on Sui."
- "Spending points and using the voucher are both signed by the customer, and the chain marks it used. Each voucher works once."
- "OctaP marks the voucher used on Sui. Applying the benefit is the store's job: it takes the discount off the goods (never the shipping), before points, and binds the voucher to this one order."
- "The voucher is used only when the customer pays, so choosing one on an order they then abandon costs them nothing."

## 6. Refund an order (6:30–7:30)

**Before:** place and pay a second order just before this step (step 2's flow), so its earn is still **Points pending**.

**Click:**
1. On that order, click **Refund order** while its points are still pending, and confirm the browser prompt.
   - **The store shows:** "The points for this order are not confirmed yet. Try again once the points are confirmed."
   - **The Inspector shows:** `reverseTransaction` · key `refund-<orderId>` · **FAILED**.
   - Nothing was reversed.
2. Wait for **Points confirmed**, then click **Refund order** again.
   - **The Inspector shows:**
     - the **same** `refund-<orderId>` row turns **CONFIRMED**;
     - the webhook `credits.reversed` arrives;
     - the order's `earnPoints` row turns **REVERSED**.
   - **The store shows:**
     - "Order refunded. Points were taken back.";
     - the order status **Refunded**, and **Points reversed** in Progress;
     - the header balance drops.
   - The Refund button is gone: only a paid order can be refunded.
3. *(Optional)* Refund the order from step 4, which was paid partly with points.
   - **The Inspector shows** two reversals, in this order:
     - `reverseTransaction` · `refund-<orderId>`, for the earned points;
     - `reverseTransaction` · `refund-redeem-<orderId>`, which gives back the points spent at checkout.
   - The earn is always reversed first. If it can't be (for example, those points were already spent), the refund stops and the spent points are not given back.
   - An order paid fully with points has no earn, so only `refund-redeem-<orderId>` runs.

**Say:**
- "A refund reverses the points in OctaP's ledger and on Sui."
- "The same key means a refund can be retried safely but is never applied twice. The failed first attempt did nothing, so the retry under that key went through."
- "The money refund itself is VNPay's job and is out of scope here."

## 7. Exception cases (7:30–9:30)

### 7a. Double click on Pay

**Click:**
1. Place an order.
2. Double-click **Pay** quickly. Or open the order in two tabs and press Pay in both.

**Expected:**
- **The store shows:** the order is **Paid** once.
- **The Inspector shows:** exactly **one** `earnPoints` row with key `earn-<orderId>`.
- With VNPay, the page leaves for VNPay on the first click. The guard that matters there is on the IPN: VNPay may repeat it, and a repeat for a paid order earns nothing new.

**Say:**
- "Every OctaP write carries an idempotency key derived from the order. A retry returns the original result instead of earning twice."

### 7b. Budget exhausted (422)

**Setup (decided in OCT-392):** a rehearsal order whose earn already failed with 422, kept for the demo. It needs no live budget change, so it can't break the rest of the demo.
1. Provision the demo program with a **small budget**, smaller than one large order's points (for example 20,000 points at an earn rate of 5%).
2. In a rehearsal, pay a large order (for example eight **Áo măng tô dáng dài** in size L, 13.520.000 ₫; that takes all the size L stock until `npx supabase db reset`). Its earn fails with 422. Find it again under **Orders** in the header.
3. The Owner then requests a **budget top-up** in the console and a System Admin approves it, so the rest of the demo has points to earn.
   - Do this before the demo account's first earn (see "Before the demo"): with the small budget, that earn would fail too.
- A second, nearly empty organization works too, but it needs a second deployment of the store with that organization's variables.

**Expected:**
- **The store shows:**
  - the order stays **Paid**, with **Points pending** marked failed;
  - **No points for this order**: "The program's points budget is used up; the order is paid but no points were earned.";
  - a **Try earning again** button, which uses a new key (`earn-<orderId>-2`).
- **The Inspector shows:**
  - `earnPoints` · **FAILED**;
  - expanding it shows `statusCode: 422`.

**Say:**
- "OctaP never issues points beyond the budget the Owner funded."
- "The store's payment is unaffected."

### 7c. Using a voucher twice

**Click:**
1. Place an unpaid order in each tab, and choose the same voucher on both. Choosing uses nothing, so both accept it.
2. In tab 1, click **Pay** (step 5).
3. In tab 2, click **Pay**.

**Expected:**
- **The store shows:** "This voucher was already used. Remove it to pay." Tab 2's order stays unpaid; **Remove** puts it back to full price.
- **The Inspector shows:** no second `voucher.redeemed`. The voucher's rows stay REDEEMED.

### 7d. Per-member limit

**Click:**
1. Claim the limited voucher until the card reads "Limit N per member · you have N".
2. Press **Claim** once more. It stays clickable on purpose.

**Expected:**
- **The store shows:** "You already hold the most of this voucher one member can have (N). Use one first, or pick another voucher."
- **The Inspector shows:** the extra `claimVoucher` row with OctaP's 409 in its error.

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
- **Sign-in fails:** a 403 means the deployed origin is missing from the organization's sign-in origins (OCT-392); `popup-blocked` means the browser blocked the popup. Switch to the backup video.
- **VNPay is down:** switch to `PAYMENT_PROVIDER=mock` (a redeploy) or use the backup video. The OctaP side of the demo is the same.

## Rehearsals and backup video (TODO, OCT-393)

- [ ] Prepare the 422 rehearsal order for 7b, or the second organization if OCT-392 picks that.
- [ ] Dry run 1 on the deployed URL, with no manual fixes. Note the timings.
- [ ] Dry run 2 on the deployed URL, with no manual fixes.
- [ ] Record the backup video of a full run.
