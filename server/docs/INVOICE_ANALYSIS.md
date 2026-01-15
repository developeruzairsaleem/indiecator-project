# Invoice Analysis for Historical MRR Movement Inference

## Summary of Real Invoice Data

From analyzing **760 paid invoices** in `invoices_paid_2026-01-13T09-49-25.json`:

| Billing Reason        | Count | What It Means                            | MRR Movement                                      |
| --------------------- | ----- | ---------------------------------------- | ------------------------------------------------- |
| `subscription_cycle`  | 736   | Regular renewal (monthly/yearly billing) | No change - same MRR                              |
| `subscription_create` | 22    | First invoice when subscription starts   | **NEW** - already handled by `syncSubscriptions`  |
| `subscription_update` | 2     | Subscription changed (upgrade/downgrade) | **EXPANSION/CONTRACTION** - this is what we need! |
| `manual`              | (few) | Manually created invoice                 | N/A - not recurring                               |

## Key Finding

**The `subscription_update` billing_reason is the golden signal for detecting EXPANSION/CONTRACTION!**

When a subscription is upgraded or downgraded, Stripe creates an invoice with `billing_reason: "subscription_update"`. By comparing the price/amount in this invoice to the previous invoice for the same subscription, we can infer the MRR change.

---

## Invoice Structure Analysis

### Key Fields for MRR Calculation

```json
{
  "id": "in_xxx",
  "billing_reason": "subscription_update", // <-- KEY: tells us this is a change
  "subscription": "sub_xxx", // <-- Links to subscription
  "customer": "cus_xxx",
  "status": "paid",
  "amount_paid": 14900, // <-- What was actually charged
  "lines": {
    "data": [
      {
        "amount": 14900,
        "parent": {
          "subscription_item_details": {
            "subscription": "sub_xxx",
            "proration": false // <-- Important: is this a proration?
          }
        },
        "price": {
          "id": "price_xxx",
          "unit_amount": 14900, // <-- The recurring price
          "recurring": {
            "interval": "month",
            "interval_count": 1
          }
        },
        "quantity": 1
      }
    ]
  }
}
```

### Important Observations

1. **No prorations found in paid invoices** - The real data shows `proration: false` on all line items. Prorations might exist but are handled differently.

2. **Discounts are separate** - Some invoices have `discount` and `discounts` arrays with coupon info. MRR should be calculated from `price.unit_amount` (full price), not discounted amount.

3. **Line items have full price info** - Each line item contains the complete `price` object with `unit_amount` and `recurring` info.

4. **subscription_update is rare** - Only 2 out of 760 invoices are updates. This means most subscriptions don't change, but when they do, the invoice tells us.

---

## Why Proration Complexity Might Not Be an Issue

Original concern: "Proration complexity - Some edge cases with mid-cycle changes might be missed"

**Actual finding**: In this dataset, no proration line items were found in paid invoices. Stripe handles prorations as:

1. Credit for unused time on old plan (negative amount)
2. Charge for time on new plan (positive amount)

But the **non-proration line items still show the new recurring price**, which is what we need for MRR calculation.

---

## Recommended Approach

### Strategy: Use `billing_reason` as the Primary Signal

Instead of comparing ALL consecutive invoices (complex, error-prone), we should:

1. **For `subscription_create`**: Already handled by `syncSubscriptions` → NEW movement
2. **For `subscription_update`**: Create EXPANSION or CONTRACTION movement
3. **For `subscription_cycle`**: Skip - no MRR change (just renewal)
4. **For `manual`**: Skip - not recurring

### Algorithm

```javascript
async function inferMovementsFromInvoices(integrationId, accessToken) {
  // Fetch invoices with billing_reason = subscription_update
  const updateInvoices = await stripe.invoices.list({
    status: "paid",
    // We can't filter by billing_reason in API, must filter after fetch
  });

  for (const invoice of updateInvoices) {
    if (invoice.billing_reason !== "subscription_update") continue;

    // Get the subscription's previous invoice
    const prevInvoice = await findPreviousInvoice(invoice.subscription);

    const prevMrr = calculateMrrFromInvoice(prevInvoice);
    const currMrr = calculateMrrFromInvoice(invoice);

    if (currMrr !== prevMrr) {
      await createMrrMovement({
        subscriptionId: localSubId,
        previousMrr: prevMrr,
        newMrr: currMrr,
        date: new Date(invoice.created * 1000),
      });
    }
  }
}
```

---

## Database Schema Recommendation

We should store invoices for:

1. Historical analysis (can re-run inference)
2. Debugging MRR calculations
3. Linking charges to invoices

### Suggested Invoice Model

```prisma
model Invoice {
  id                    String    @id @default(uuid())
  platformId            String    // Stripe invoice ID (in_xxx)

  // Key fields for MRR inference
  billingReason         String    // subscription_create, subscription_update, subscription_cycle
  subscriptionPlatformId String?  // Links to subscription

  // Amount info
  amountDue             Int       @default(0)
  amountPaid            Int       @default(0)
  subtotal              Int       @default(0)
  total                 Int       @default(0)
  currency              String    @default("usd")

  // Dates
  invoiceDate           DateTime?
  periodStart           DateTime?
  periodEnd             DateTime?
  paidAt                DateTime?

  // Status
  status                String    // draft, open, paid, void, uncollectible

  // Links
  customerId            String?
  customer              Customer? @relation(...)
  integrationId         String
  integration           Integration @relation(...)

  // For detailed analysis
  hostedInvoiceUrl      String?
  invoicePdf            String?

  createdAt             DateTime  @default(now())
  updatedAt             DateTime  @updatedAt

  @@unique([platformId, integrationId])
}
```

### Invoice Line Items (Optional but useful)

```prisma
model InvoiceLineItem {
  id                    String    @id @default(uuid())
  platformId            String    // Stripe line item ID (il_xxx)

  invoiceId             String
  invoice               Invoice   @relation(...)

  amount                Int
  quantity              Int       @default(1)
  isProration           Boolean   @default(false)

  // Price info for MRR calculation
  pricePlatformId       String?
  priceAmount           Int?
  priceInterval         String?
  priceIntervalCount    Int?

  description           String?

  @@unique([platformId])
}
```

---

## Summary

| Item                           | Status                    | Notes                                    |
| ------------------------------ | ------------------------- | ---------------------------------------- |
| Real prorations in data        | ❌ None found             | Simplifies implementation                |
| `subscription_update` invoices | ✅ 2 found                | Perfect signal for EXPANSION/CONTRACTION |
| Price info in line items       | ✅ Available              | Contains `unit_amount`, `interval`, etc. |
| Discount handling              | ⚠️ Need to use full price | `price.unit_amount` not `amount_paid`    |
| Should store invoices          | ✅ Yes                    | Enables re-running analysis, debugging   |

## Next Steps

1. Add Invoice model to Prisma schema (with `billingReason` field!)
2. Implement `syncInvoices()` to store invoice data
3. Implement `inferMovementsFromInvoices()` focusing on `subscription_update` billing reason
4. Skip proration handling initially - it's not present in this dataset
