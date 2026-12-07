# PoolProof

A daily Solana concentration field report. PoolProof asks a narrow, checkable question: **how much of a token’s observed pool reserves sits in its largest pool, and what remains without it?**

## Run

No build step, dependencies, wallet, or account is required to view the report. From this directory:

```powershell
python -m http.server 8000
```

Open `http://localhost:8000`. ES modules and the JSON snapshot require HTTP; opening `index.html` directly is unsupported. The site can be deployed unchanged to any static web host. All visual assets are local; there are no remote font, tracking or analytics requests.

## Demo

Live report: https://mr-datatools.github.io/poolproof/

Live walkthrough: https://mr-datatools.github.io/poolproof/demo.html

[Open the local guided demo](./demo.html). A print-ready two-page edition is available as [Download report PDF](data/edition.pdf) and through the report section.

![PoolProof overview](screenshots/overview.png)
![Largest-pool exclusion scenario](screenshots/scenario.png)
![Pool-level source evidence](screenshots/evidence.png)
![Comparison on a 390-pixel mobile display](screenshots/mobile.png)

The screenshots and walkthrough show the 7 December 2026 edition. The live report and its downloadable PDF use the latest successful publication.

The source snapshot records endpoint URLs, retrieval times and SHA-256 fingerprints of the responses. The normalized pool rows are included for recalculation. Original provider response bodies are not archived.

## How CoinGecko API is used

CoinGecko is a core data dependency. The server-side collector calls `/api/v3/coins/markets` for USD prices, 24h percentage changes and observation timestamps for eight explicit coin IDs. These values drive the market-price comparison column, absolute-24h-move sorting, the market-move/concentration observation, source-linked token details and CSV evidence. The keyless onchain route uses GeckoTerminal by CoinGecko: `/api/v2/networks/solana/tokens/{mint}/pools?include=dex&page=1`. Authenticated CoinGecko access uses the corresponding `/api/v3/onchain` route. Pool addresses, whole-pool reserves and DEX identities drive the reserve concentration calculations. Every token and pool has a direct public source link.

## How Solana is used

The application analyses pools on **Solana**, joining a fixed basket of eight SPL token mint addresses (JUP, JTO, ORCA, RAY, PYTH, HNT, BONK and WIF) to their CoinGecko coin IDs. The collector checks that each pool's base-token or quote-token relationship contains the requested Solana mint. Solana pool and mint addresses are preserved in the snapshot, drilldowns and CSV. This is a read-only Solana analytics application: it does not connect wallets, submit transactions, or deploy an onchain program.

## Built during the hackathon

This working PoolProof prototype was built during the hackathon: the report interface, validated concentration calculations, public-data collector, evidence exports, automated daily publication workflow and walkthrough. CoinGecko and GeckoTerminal supply the underlying public market and onchain data; PoolProof adds the concentration analysis and reporting experience.

## Data and daily update

`data/latest.json` is the public-data evidence snapshot. A read-only collector is provided in `tools/refresh.py`:

```powershell
python tools/refresh.py
```

The Pages publication workflow supports a manual first publication of the fixed, verified snapshot. Subsequent daily runs at **05:17 UTC** and manual refresh runs collect a complete fresh edition and validate before deployment. Ordinary Git pushes do not publish an older checked-in data copy. A collection or validation failure stops publication and preserves the existing published site and its last successful snapshot. The displayed UTC observation time and stale warning make that age visible. GitHub's scheduler can run later than its scheduled time.

Optional server-side variables are `COINGECKO_DEMO_API_KEY` and `COINGECKO_PRO_API_KEY`; the default path is keyless. The collector reads process environment variables, not a `.env` file automatically. See `.env.example` for blank variable names. Do not put credentials in frontend files or the snapshot. “Reload snapshot” fetches the published JSON file again, rather than calling a live market API. When the network fails, the report can use its previously verified browser-local snapshot with a visible warning. A snapshot older than 24 hours is flagged stale. A never-loaded offline browser shows an actionable failure state and no invented numbers.

## Methodology

- For each token, accept finite positive reported reserves and a non-empty pool address; deduplicate pool addresses within that token. Invalid/duplicate records are counted as exclusions. Pool ordering is descending reserves, with an address tie-break.
- Total observed reserves = sum of accepted pool-wide reserves in USD. Largest pool share = largest accepted reserve / total. “Without largest” = total − largest reserve. This is a concentration scenario, not a liquidity withdrawal simulation.
- Effective pool count = `1 / sum(reserve_share²)`. With equally sized pools this equals the actual pool count; reserve concentration reduces it.
- Dominant venue groups accepted reserves by exact DEX ID (falling back to its name, or `unknown`). Its share and remaining reserves without that venue reveal concentration across several pools on one DEX. Grouping is a venue dependency view, not evidence of common liquidity-provider ownership.
- Official CoinGecko `/coins/markets` USD price and 24h percentage changes are displayed alongside pool concentration. The editorial observation selects the largest **absolute** available 24h price move in the cohort and reports that token's largest-pool share. This cross-section is descriptive; it establishes no causal or predictive relationship. Its market source and observation timestamp are shown in token details.
- The hero uses the unweighted median of largest-pool shares for tokens with at least one valid pool. No-data tokens do not enter its denominator. The “>50%” count uses a strict threshold.
- Unique pool count deduplicates addresses across the cohort. A pool may serve several tokens. Token totals must never be added into a cohort liquidity total: that would double-count pools and misattribute whole-pool reserves.
- For each mint, only the provider’s **first page**, up to **20 returned rows**, is requested in **provider order**. The documented default `h24_volume_usd_liquidity_desc` ranks by a combination of 24h USD volume and liquidity, not reserve value alone ([CoinGecko endpoint documentation](https://docs.coingecko.com/reference/top-pools-contract-address)). The collector then filters valid observations and sorts that returned sample locally by reported reserves. This does not establish the 20 largest pools across all provider pages. The UI reports how many token pages reach the limit, counting excluded source rows when available. **Missing pools can change rankings and reserve shares**, including which pool is largest. Returned pools are a limited observed sample, not all liquidity venues. Snapshot methodology records cohort selection. Pool reserves are not executable depth, token-side reserves, price-impact estimates, or TVL attributable to the token.

## Interaction and exports

Search by symbol/name/address, sort, inspect pool source links, and toggle exclusion of the largest pool. Selecting a token moves focus to its detail heading and scrolls that evidence into view; “Back to comparison” returns to the controls. A filter that excludes the selected token hides its detail, so an empty search does not leave unrelated evidence visible. The exclusion view preserves each token's original denominator so the faded portion shows the removed share. The CSV exports pool-level evidence for the current search filter, including timestamps, reserve shares, addresses and source URLs; the scenario does not mutate source amounts. The JSON download preserves the raw published snapshot. Print the page for a static report. Clipboard copying requires a secure browser context (localhost is supported).

## Verify

```powershell
node --test tests/calculations.test.mjs
```

Tests cover reserve weighting, exclusions, duplicate addresses, cross-token pool reuse, empty input, numeric overflow, median, threshold, freshness and CSV formula protection. `calculations.mjs` has no browser dependencies. UI uses semantic buttons, visible keyboard focus, responsive layouts and reduced-motion preferences.

## Project layout

```text
index.html              Report document
styles.css              Responsive editorial design
app.js                  Snapshot loading and report interactions
calculations.mjs        Pure validated calculations and CSV export
data/latest.json        Public snapshot (collector-owned)
tools/refresh.py         Read-only public collector
tests/                  Calculation checks
```

Public data provided by CoinGecko and GeckoTerminal by CoinGecko. Public research demonstration; not investment advice. This project does not execute trades or accept wallet connections.
