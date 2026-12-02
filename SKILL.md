---
name: shopify-sales-and-stock
description: Pull real Shopify sales (daily, hourly, by country) and stock for the exact product an ad links to, using the Shopify CLI and ShopifyQL. Use to judge Meta ads on store sales, build a blended sales-to-spend ratio, reconcile Meta purchase value, or check whether an ad's product is sold out. Triggers - "Shopify sales", "blended ROAS", "store sales vs ad spend", "is this product in stock", "sold out sizes in catalog ads".
---

# Shopify sales and stock for ad decisions

Ad platforms report what their pixel saw. The store reports what was actually sold. This skill gets the store side quickly and the same way every time, so ad decisions rest on real sales and on products that can actually be bought.

## When to use

- Before any budget change or ad review: what did the store sell, by day, in the country the ads target?
- To compute a blended ratio: store sales divided by ad spend for the same days.
- To reconcile Meta's reported purchase value with the store.
- Before launching, scaling or reviving an ad: is the product it links to in stock, in the sizes people buy?
- When catalog ads keep spending on products that look in stock but are missing their core sizes.

## Inputs needed

- The exact store domain, in the form `<name>.myshopify.com`. Ask the store owner, or read it in Shopify admin under Settings, Domains.
- Someone with admin access to approve the CLI login in a browser (one time).
- For the blended ratio: ad spend for the same dates and the same country, in the same currency.
- For stock checks: the ad's destination link.

## Step 1. Connect the store (one time, about 2 minutes)

```bash
npm install -g @shopify/cli

shopify store auth \
  --store <name>.myshopify.com \
  --scopes read_products,read_orders,read_all_orders,read_inventory,read_customers,read_analytics,read_reports,read_marketing_events,read_price_rules,read_discounts
```

A browser opens, the admin approves, and the CLI stores the token itself. You do not create an app, copy a token or run a callback server.

Confirm you are on the right store:

```bash
shopify store execute --store <name>.myshopify.com \
  --query 'query { shop { name myshopifyDomain primaryDomain { url } currencyCode ianaTimezone } }'
```

Rules:
- **Ask for every scope up front.** Adding one later means another browser approval with the owner. Why: `read_reports` is the one people forget, and without it every ShopifyQL query returns ACCESS_DENIED. `read_all_orders` is needed for anything older than 60 days, which covers any year-on-year comparison.
- **The admin URL handle is often not the store domain.** `admin.shopify.com/store/acme-shop` does not mean `acme-shop.myshopify.com`. Newer stores get a random domain such as `x1y2z3-ab.myshopify.com`. Why: a wrong but plausible domain also returns 401 on the REST endpoint, so a 401 tells you nothing. Only `shop { myshopifyDomain }` confirms it.
- **Note `ianaTimezone` and `currencyCode`.** Every daily and hourly figure is in the store's timezone and currency. The ad account may use a different timezone, which shifts sales across midnight.
- One store per `shopify store auth`. Brands with separate country stores need one login each.

Dead ends to skip (each cost us hours):
- Legacy custom apps (Settings, Apps, Develop apps): new ones are blocked since 1 January 2026.
- Hand-rolled OAuth flows with a localhost callback: the redirect URI gets rejected.
- Client credentials grant: returns `shop_not_permitted`.
- Pinning an old API version for ShopifyQL: old versions are gone. Use the default.

## Step 2. Pull sales with ShopifyQL

Use the bundled script. It wraps `shopify store execute`, uses the current response shape, and returns rows as JSON keyed by column name.

```bash
node scripts/shopifyql.mjs <name>.myshopify.com "<ShopifyQL>"
node scripts/shopifyql.mjs <name>.myshopify.com "<ShopifyQL>" --csv
SHOPIFY_STORE=<name>.myshopify.com node scripts/shopifyql.mjs "<ShopifyQL>"   # store from an env var
```

### Daily sales in one country

```
FROM sales SHOW orders, gross_sales, total_sales
WHERE shipping_country = 'India'
GROUP BY day SINCE -14d UNTIL today ORDER BY day
```

### Hourly sales today (for sale days and launches)

```
FROM sales SHOW orders, total_sales
WHERE shipping_country = 'India'
GROUP BY hour SINCE today ORDER BY hour
```

Hours are in the store timezone. If your store returns a parse error on `hour`, pull today's orders with GraphQL (`orders(query:"created_at:>=YYYY-MM-DD")` with `createdAt` and `totalPriceSet`) and bucket them yourself.

### Other useful pulls

- Best days in a period: add `ORDER BY total_sales DESC LIMIT 10`.
- Same window last year: change `SINCE` and `UNTIL` to fixed dates, for example `SINCE 2025-11-18 UNTIL 2025-11-25`.
- By product: `GROUP BY product_title`.
- By region: `GROUP BY billing_region`.
- Monthly overview: `SHOW gross_sales, discounts, returns, net_sales, total_sales, orders GROUP BY month SINCE -13m ORDER BY month`.

Columns that worked in our tests: `gross_sales, discounts, returns, net_sales, total_sales, orders`. Columns that returned errors in our tests (do not waste a call): `ordered_item_quantity`, `net_quantity`, `payment_method_name`, `variant_title`.

If you write the GraphQL yourself: there is no `... on TableResponse` fragment any more, `rows` replaced `rowData`, and `parseErrors` is a plain string list with no subfields.

## Step 3. Pick the right sales column

| Column | What it is | Use it for |
|---|---|---|
| `gross_sales` | Item price times quantity, before discounts and returns | Reconciling with Meta's purchase value |
| `total_sales` | After discounts and returns, plus shipping and tax | Judging business results and ad decisions |
| `net_sales` | After discounts and returns, before shipping and tax | Margin work |

Why two columns:
- Meta books the cart value when the pixel fires and never learns about refunds or returns. `total_sales` is net of returns, so it will always look short of Meta. Use `gross_sales` when the question is "is the pixel counting correctly?" In stores where the pixel works, Meta and `gross_sales` usually land within a few percent of each other.
- Returns and discounts are real money lost. When the question is "are the ads paying for themselves?", use `total_sales`.
- Returns are dated to the day the refund was processed, not the order date. Over a single week or month the return figure can look odd (monthly return rates above 100% happen). Lifetime totals are exact.

Always say which column a number is in. "Sales" alone causes arguments.

## Step 4. Blended ratio (store sales divided by ad spend)

```
blended ratio = store total_sales for the dates and country
              / total ad spend for the same dates and country
```

Method:
1. Pull daily `total_sales` and `orders` for the country the ads target.
2. Pull daily ad spend for the same dates and country from the ad account.
3. Put them in one table, day by day, then a 3-day and a 7-day total.
4. Judge moves on the 3-day and 7-day trend, never one day.

Rules:
- **Same dates, same country, same currency.** A store that ships worldwide will include foreign orders that your Indian ads did not drive. Filter with `shipping_country`.
- **The blended ratio includes organic, email, repeat buyers and other ad channels.** It does not prove one ad set works. It tells you whether total spend is being paid back. Use it next to platform data, never instead of it.
- **State caveats next to the table:** other agencies or channels spending in the same period, ads stopped by rejections, a sale or price change, stock-outs.
- For a period review, add the same window last year as a column. Seasonality explains more than most ad changes.

Example table (example numbers only):

| Day | Orders | total_sales (Rs) | Meta spend (Rs) | Sales per Rs 1 of spend |
|---|---|---|---|---|
| 18 Nov | 41 | 1,02,500 | 30,000 | 3.4 |
| 19 Nov | 37 | 88,800 | 31,000 | 2.9 |
| 20 Nov | 52 | 1,35,200 | 32,000 | 4.2 |
| 3-day | 130 | 3,26,500 | 93,000 | 3.5 |

## Step 5. Stock for the exact product an ad links to

Never judge stock by product name or by the catalog view. Check the product the ad actually sends people to.

1. Open the ad's destination link and take the product id. It is in the URL (for example a `?variant=` or a product id parameter added by the catalog feed), or look up the handle with `productByIdentifier(identifier: {handle: "<handle>"})` (`productByHandle` is deprecated).
2. Query by id. Use aliases to check several products in one call:

```graphql
query {
  a: product(id: "gid://shopify/Product/<id1>") {
    title status totalInventory
    variants(first: 30) { nodes { title sku inventoryQuantity inventoryPolicy availableForSale } }
  }
  b: product(id: "gid://shopify/Product/<id2>") {
    title status totalInventory
    variants(first: 30) { nodes { title sku inventoryQuantity inventoryPolicy availableForSale } }
  }
}
```

```bash
shopify store execute --store <name>.myshopify.com --output-file stock.json --query '<the query above>'
```

How to read it:
- **`inventoryPolicy: CONTINUE` means the store keeps selling when stock hits zero.** Usually this is a made-to-order item. Negative stock with CONTINUE is normal and is not a problem.
- **`inventoryPolicy: DENY` with `inventoryQuantity` 0 or less means that size cannot be bought.**
- **The same quantity on every size, such as 100 or 1000, is a placeholder** for made-to-order items, not real stock.
- `totalInventory` hides the problem. A product with 40 units can have all 40 in XS and XXL.
- Check `status` too. A `DRAFT` or `ARCHIVED` product behind a live ad is a dead page.

Rules:
- **Do not run, scale or revive an ad whose product is sold out in the core sizes.** Why: the ad keeps buying clicks that land on a page where the shopper's size is greyed out. The spend looks like a creative problem when it is a stock problem.
- **Catalog ads keep showing products that are partly sold out.** The feed sends each size as its own item, and the product stays eligible while any size is in stock, so a dress with only XXL left keeps getting served to shoppers who wear M. Each week, list products in active catalog ads where the core sizes (for apparel, usually S, M, L) are unavailable, and exclude them from the product set or fix the feed.
- **Meta's `product_id` breakdown returns variant ids, not product ids.** Map them through `productVariant(id: ...)` before you look up stock.
- **Search by id, not title.** If you must search by title, this syntax works: `title:Almond* AND title:Brown* AND status:active`. Quoted titles with `*` return nothing.

## Common traps

- **The live offer is on the website, not in the discount list.** `discountNodes` can hold thousands of old one-use codes. Open the site to see what shoppers see today.
- **A sudden drop in orders can be a stale output file.** Check the file's timestamp before you report a crash.
- **Today is not finished.** Compare today with the same hours of earlier days, not with full days.
- **Timezone mismatch.** Store in IST and ad account in another timezone will put late-night orders on the wrong day.
- **Multi-store brands.** A brand may serve two countries from one store, or run one store per country. Confirm which store serves the country you are judging.

## Worked example (example numbers only)

Question: "Our prospecting ad set for a dress spent Rs 18,000 in 3 days with weak results. Kill it?"

1. Daily India sales for 7 days: store `total_sales` steady at about Rs 1 lakh a day; blended ratio 3.3 over 7 days and 3.1 over the last 3 days. The account overall is fine.
2. Stock check on the product id from the ad link: S and M at 0 with `DENY`, L at 2, XL at 14. `totalInventory` 16 looks healthy.
3. Decision: the ad is sending traffic to a page where most buyers cannot pick their size. Pause the ad until S and M are restocked; do not judge the creative on these 3 days. Remove the product from the catalog product set as well.

## What good output looks like

- A daily table with orders, the named sales column, ad spend and the ratio, plus 3-day and 7-day totals, for one stated country, timezone and currency.
- Each number labelled with its column (`gross_sales` or `total_sales`) and the date range.
- Caveats written next to the table, not buried below it.
- For every ad discussed: product id, status, and size-by-size stock with the inventory policy, in one line each.
- A clear action per product: run, pause until restock, or remove from the catalog set.
