"""Render the print companion as HTML. Use Chromium's print-to-PDF feature for A4."""
import argparse
import json
from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
from html import escape
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1]


def compact(n):
    if n >= 1000000:
        return f"${n/1000000:,.2f}M"
    if n >= 1000:
        return f"${n/1000:,.1f}K"
    return f"${n:,.0f}"


def link(url, title):
    return f'<a href="{escape(url, quote=True)}">{escape(title)}</a>'


def render(snap):
    tokens = []
    for t in snap["tokens"]:
        pools = sorted(t["pools"], key=lambda p: (-p["reserveUsd"], p["address"]))
        values = [Decimal(str(p["reserveUsd"])) for p in pools]
        total = sum(values)
        if not total:
            continue
        venues = defaultdict(Decimal)
        names = {}
        for p, value in zip(pools, values):
            venues[p["dexId"]] += value
            names[p["dexId"]] = p["dex"]
        dex = max(sorted(venues), key=venues.get)
        tokens.append(dict(t, pools=pools, total=total, share=values[0]/total,
                           remaining=total-values[0], dex=escape(str(names[dex])), dexShare=venues[dex]/total))
    tokens.sort(key=lambda t: (-t["share"], t["symbol"]))
    top = tokens[0]
    n = len(tokens)
    k = sum(t["share"] > Decimal("0.5") for t in tokens)
    capped = sum(len(t["pools"]) + t.get("excludedPoolRows", 0) >= 20 for t in tokens)
    unique = len({p["address"] for t in tokens for p in t["pools"]})
    mid = median(t["share"]*100 for t in tokens)
    stamp = datetime.fromisoformat(snap["asOf"].replace("Z", "+00:00")).astimezone(timezone.utc)
    date = stamp.strftime("%d %b %Y").upper()
    when = stamp.strftime("%H:%M UTC")
    largest = top["pools"][0]
    currencies = lambda d: f"${d:,.0f}"
    table = "".join(f'<tr><td><b>{escape(t["symbol"])}</b><small>{escape(t["name"])}</small></td>'
                    f'<td><div class="bar"><i style="width:{t["share"]*100:.3f}%"></i></div></td>'
                    f'<td>{t["share"]*100:.1f}%</td><td>{compact(t["total"])}</td><td>{compact(t["remaining"])}</td></tr>' for t in tokens)
    ledger = "".join(f'<tr><td>{i+1:02d}</td><td>{link(p["sourceUrl"],p["name"])}<small>{escape(p["dex"])}</small></td>'
                     f'<td>{currencies(Decimal(str(p["reserveUsd"])))}</td><td>{Decimal(str(p["reserveUsd"]))/top["total"]*100:.1f}%</td></tr>' for i,p in enumerate(top["pools"][:5]))
    moved = [t for t in tokens if t["market"]["change24hPct"] is not None]
    mover = max(moved, key=lambda t: abs(t["market"]["change24hPct"])) if moved else None
    market_note = (f'{link(mover["market"]["sourceUrl"],mover["symbol"])} had the largest absolute 24-hour move in this group '
                   f'({mover["market"]["change24hPct"]:+.2f}%). Its largest observed pool held {mover["share"]*100:.1f}% of its reported reserves.' if mover else 'No 24-hour market change was reported in this edition.')
    head = f'<header><b>◒ poolproof.</b><span>SOLANA LIQUIDITY REPORT</span><span>{date} &nbsp; / &nbsp; {when}</span></header>'
    def foot(number):
        return f'<footer><span>{link("https://www.coingecko.com/en/api","Price data by CoinGecko")} &nbsp; · &nbsp; {link("https://www.geckoterminal.com","On-chain data provided by GeckoTerminal")}</span><span>{number} / 2</span></footer>'
    return f'''<!doctype html><html lang="en"><meta charset="utf-8"><title>PoolProof | Solana liquidity | {date}</title>
<style>
@page{{size:A4;margin:0}}*{{box-sizing:border-box}}html,body{{margin:0;font:10pt/1.42 Arial,sans-serif;color:#14232a;background:#f5f4ee}}.sheet{{position:relative;width:210mm;height:296mm;padding:14mm 16mm 16mm;break-after:page;overflow:hidden}}.sheet:last-of-type{{break-after:auto}}header,footer{{display:flex;align-items:center;justify-content:space-between}}header{{padding-bottom:4mm;border-bottom:1px solid #9ba8a0}}header b{{font-size:17pt;letter-spacing:-1pt}}header span,footer,.k,.meta{{font:7.5pt/1.4 Arial,sans-serif;letter-spacing:.06em}}.k{{color:#41554a;font-weight:bold;margin:8mm 0 2mm}}h1,h2{{font-family:Georgia,serif;font-weight:400;letter-spacing:-.045em;line-height:1.04;margin:0}}h1{{font-size:38pt}}h2{{font-size:28pt}}p{{margin:2mm 0 3mm}}.lead{{font-size:12pt;max-width:165mm}}.hero{{display:flex;margin:6mm 0 4mm;background:#152831;color:#fff;padding:6mm 7mm;gap:8mm;align-items:center}}.hero strong{{font:38pt/.96 Georgia,serif;color:#d1f574;white-space:nowrap}}.hero p{{font-size:10pt;margin:0}}table{{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}}td,th{{text-align:right;padding:2.3mm 1mm;border-bottom:1px solid #cbd3c8}}td:first-child,th:first-child{{text-align:left}}th{{font-weight:normal;font-size:7.5pt;color:#43544b}}td{{font-size:10pt}}td small{{display:block;font-size:7.5pt;color:#4b5c53}}.bar{{width:39mm;background:#d6dbd3;height:3mm}}.bar i{{display:block;background:#536448;height:100%}}.box{{background:#e3e9db;padding:4mm 5mm;margin:5mm 0 0}}.box b,.k{{font-size:8pt}}.box p{{margin:1.4mm 0 0}}.meta{{color:#43554e;letter-spacing:0}}footer{{position:absolute;bottom:9mm;left:16mm;right:16mm;padding-top:3mm;border-top:1px solid #8b9a90;letter-spacing:0}}a{{color:inherit;text-decoration:underline;text-underline-offset:2px}}.ledger td:nth-child(2),.ledger th:nth-child(2){{text-align:left}}.pair{{display:grid;grid-template-columns:1fr 1fr;gap:6mm}}.pair p{{font-size:9.4pt}}.pair strong{{font:22pt Georgia,serif;display:block;margin:2mm 0}}.scope{{font-size:9.3pt;line-height:1.5}}*{{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style><body><section class="sheet">{head}<div class="k">DAILY EDITION &nbsp; / &nbsp; RESERVE CONCENTRATION</div>
<h1>Where the reserves sit.</h1><p class="lead">{k} of {n} tokens have more than half of their observed pool reserves in a single Solana pool.</p>
<div class="hero"><strong>{mid:.1f}%</strong><p>Median largest-pool share across the {n} tokens.<br>Coverage spans {unique} distinct pools in this edition.</p></div>
<table><thead><tr><th>Token</th><th>Share in largest pool</th><th>Largest</th><th>Observed total</th><th>Without largest</th></tr></thead><tbody>{table}</tbody></table>
<div class="box"><b>MARKET CONTEXT</b><p>{market_note}</p></div>
<p class="meta">Each row uses its own observed pool reserves as the denominator. Shared pools may appear under several tokens.</p>{foot(1)}</section>
<section class="sheet">{head}<div class="k">POOL EVIDENCE &nbsp; / &nbsp; HIGHEST SINGLE-POOL SHARE</div>
<h2>{escape(top["symbol"])} under the surface.</h2><p class="lead">Of {currencies(top["total"])} in reported reserves across {len(top["pools"])} observed pools, {currencies(Decimal(str(largest["reserveUsd"])))} sits in {link(largest["sourceUrl"],largest["name"])} on {escape(largest["dex"])}.</p>
<div class="pair"><div class="box"><b>EXCLUDE THE LARGEST POOL</b><strong>{currencies(top["remaining"])}</strong><p>Observed reserves remaining across the other pools.</p></div><div class="box"><b>DOMINANT DEX ID</b><strong>{top["dexShare"]*100:.1f}%</strong><p>Share across pools on {top["dex"]}, grouped by the provider's exact venue ID.</p></div></div>
<div class="k">FIVE LARGEST POOLS &nbsp; / &nbsp; SOURCE LINKS</div>
<table class="ledger"><thead><tr><th>#</th><th>Pool / venue</th><th>Reported reserves</th><th>Share</th></tr></thead><tbody>{ledger}</tbody></table>
<div class="k">HOW TO READ THIS EDITION</div><p class="scope">The provider selects pools using 24-hour volume and liquidity. In this edition {capped} of {n} tokens reached its 20-pool page limit. We rank the returned pools by reported reserves. Unobserved pools can change the shares and rankings. Each reserve covers both sides of a pool. Execution depth and slippage depend on position ranges, routing and trade size.</p>
<p class="scope">Market observations come from CoinGecko's coins/markets endpoint. Pool relations and reserves come from GeckoTerminal by CoinGecko. {link(top["sourceUrl"],"Inspect the token's pool sources")} or {link(top["market"]["sourceUrl"],"open its market record")}.</p>{foot(2)}</section></body></html>'''


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, default=ROOT/"data/latest.json")
    parser.add_argument("--html", required=True, type=Path)
    args = parser.parse_args()
    args.html.write_text(render(json.loads(args.snapshot.read_text(encoding="utf-8"))), encoding="utf-8")
