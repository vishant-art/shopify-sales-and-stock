#!/usr/bin/env node
/**
 * ShopifyQL runner over the Shopify CLI (`shopify store execute`).
 *
 * Auth: run `shopify store auth --store <store>.myshopify.com --scopes ...` once
 * (see SKILL.md). The CLI keeps the token itself. This script never reads or
 * stores a token.
 *
 * Usage:
 *   node shopifyql.mjs <store.myshopify.com> "<ShopifyQL>"
 *   SHOPIFY_STORE=<store.myshopify.com> node shopifyql.mjs "<ShopifyQL>"
 *   node shopifyql.mjs <store> "<ShopifyQL>" --csv
 *
 * Import:
 *   import { shopifyql } from './shopifyql.mjs';
 *   const rows = await shopifyql('store.myshopify.com', 'FROM sales SHOW total_sales GROUP BY day SINCE -7d');
 */
import { execFile } from 'node:child_process';
import { readFile, unlink } from 'node:fs/promises';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);

const USAGE = `ShopifyQL runner (uses the Shopify CLI; no token handling)

Usage:
  node shopifyql.mjs <store.myshopify.com> "<ShopifyQL>" [--csv]
  SHOPIFY_STORE=<store.myshopify.com> node shopifyql.mjs "<ShopifyQL>" [--csv]

Before first use:
  npm install -g @shopify/cli
  shopify store auth --store <store.myshopify.com> --scopes read_products,read_orders,read_all_orders,read_inventory,read_customers,read_analytics,read_reports,read_marketing_events,read_price_rules,read_discounts

Example:
  node shopifyql.mjs my-store.myshopify.com "FROM sales SHOW orders, gross_sales, total_sales GROUP BY day SINCE -7d ORDER BY day"

Output: JSON array of rows keyed by column name (or CSV with --csv).`;

export async function shopifyql(store, ql) {
  if (!store || !/\.myshopify\.com$/.test(store)) {
    throw new Error(`Store must be the exact <name>.myshopify.com domain, got "${store}"`);
  }
  const out = join(tmpdir(), `shopifyql-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  const query = `query { shopifyqlQuery(query: ${JSON.stringify(ql)}) { parseErrors tableData { columns { name dataType } rows } } }`;

  try {
    await run('shopify', ['store', 'execute', '--store', store, '--output-file', out, '--query', query],
      { maxBuffer: 64 * 1024 * 1024 });
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error('Shopify CLI not found. Install it with: npm install -g @shopify/cli');
    throw new Error(`shopify store execute failed: ${(err.stderr || err.message || '').toString().trim()}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(await readFile(out, 'utf8'));
  } finally {
    await unlink(out).catch(() => {});
  }

  const res = (parsed.data || parsed).shopifyqlQuery;
  if (res?.parseErrors?.length) throw new Error(`ShopifyQL: ${res.parseErrors.join('; ')}`);
  return res?.tableData?.rows ?? [];
}

function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = v => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(USAGE);
    process.exit(0);
  }
  const csv = args.includes('--csv');
  const pos = args.filter(a => !a.startsWith('--'));
  const [store, ql] = pos.length >= 2 ? pos : [process.env.SHOPIFY_STORE, pos[0]];
  if (!store || !ql) {
    console.error(USAGE);
    process.exit(1);
  }
  try {
    const rows = await shopifyql(store, ql);
    console.log(csv ? toCsv(rows) : JSON.stringify(rows, null, 2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
