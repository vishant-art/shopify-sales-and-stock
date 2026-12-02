# shopify-sales-and-stock

Connect a Shopify store with the Shopify CLI, pull sales with ShopifyQL, compare sales with ad spend, and check stock for the exact product an ad links to.

A Claude Code skill. It is part of [cosmisk-skills](https://github.com/vishant-art/cosmisk-skills), a set of skills for running Meta ads for D2C brands. The lessons come from Smashed, our performance marketing agency. Published by [Cosmisk](https://cosmisk.com).

## Install

```bash
git clone https://github.com/vishant-art/shopify-sales-and-stock ~/.claude/skills/shopify-sales-and-stock
```

Start a new Claude Code session and the skill loads. To use it in one project only, clone it into that project's `.claude/skills/` folder.

## Needs

- Node.js 18 or newer.
- Shopify CLI with the `shopify store` commands: `npm install -g @shopify/cli`. Check that `shopify store execute --help` works.
- A store owner or staff account with admin access to approve one browser login (`shopify store auth`, see SKILL.md step 1). No app and no copied token.

## First run

```bash
cd ~/.claude/skills/shopify-sales-and-stock
node scripts/shopifyql.mjs --help
```

You should see the usage, the one-time `shopify store auth` command with every scope, and an example query. After the login, run `node scripts/shopifyql.mjs <name>.myshopify.com "FROM sales SHOW orders, gross_sales, total_sales GROUP BY day SINCE -7d ORDER BY day"` to get a JSON row per day. If you pass anything other than a `.myshopify.com` domain, it stops and says so. In Claude Code, say "pull last 14 days of Shopify sales for India and divide by Meta spend".

## Inside

- `SKILL.md`: the method and the rules, with the reason for each.
- `scripts/`: helper scripts. Run any of them with `--help` first.

## Use with care

Read the rules in SKILL.md and check what Claude produces before you use it. Example numbers are labelled as examples. Nothing here promises a result.

## Licence

MIT. See [LICENSE](LICENSE).
