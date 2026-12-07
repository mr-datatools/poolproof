"""Collect one complete PoolProof edition from CoinGecko and its onchain pool service.

Run with Python 3.10+. The default path uses public, keyless, read-only endpoints.
Optional Demo or Pro credentials are sent in headers, server-side only.
"""

import argparse
import hashlib
import json
import math
import os
import re
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener


ROOT = Path(__file__).resolve().parents[1]
BASKET = (
    ('jupiter-exchange-solana', 'JUP', 'Jupiter', 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'),
    ('jito-governance-token', 'JTO', 'Jito', 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL'),
    ('orca', 'ORCA', 'Orca', 'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE'),
    ('raydium', 'RAY', 'Raydium', '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R'),
    ('pyth-network', 'PYTH', 'Pyth Network', 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3'),
    ('helium', 'HNT', 'Helium', 'hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux'),
    ('bonk', 'BONK', 'Bonk', 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'),
    ('dogwifcoin', 'WIF', 'dogwifhat', 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'),
)
MINT = re.compile(r'^[1-9A-HJ-NP-Za-km-z]{32,44}$')


def utc_stamp():
    return datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')


def number(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        value = float(value)
    except (ValueError, TypeError, OverflowError):
        return None
    return value if math.isfinite(value) else None


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # Never forward an API-key header to another destination.


def read_json(url, auth, receipts):
    req = Request(url, headers={'Accept': 'application/json', 'User-Agent': 'PoolProof-Report/1.0', **auth})
    for attempt in range(3):
        try:
            with build_opener(NoRedirect()).open(req, timeout=25) as response:
                raw = response.read()
                payload = json.loads(raw)
            receipts.append({'url': url, 'retrievedAt': utc_stamp(), 'sha256': hashlib.sha256(raw).hexdigest()})
            return payload
        except HTTPError as exc:
            if attempt == 2 or exc.code not in {429, 500, 502, 503, 504}:
                raise RuntimeError(f'{url.split("?")[0]} returned HTTP {exc.code}') from None
            retry = exc.headers.get('Retry-After', '')
            pause = int(retry) if retry.isdigit() else (65 if exc.code == 429 else 10 * (attempt + 1))
            if pause > 180:
                raise RuntimeError(f'Provider requested {pause}s cooldown; retry later') from None
            print(f'HTTP {exc.code}; waiting {max(1, pause)} seconds before retry.', flush=True)
            time.sleep(max(1, pause))
        except (URLError, TimeoutError):
            if attempt == 2:
                raise RuntimeError(f'Could not reach {url.split("?")[0]}') from None
            time.sleep(3 * (attempt + 1))


def pool_rows(payload, mint, api_url):
    rows = payload.get('data')
    if not isinstance(rows, list) or not rows:
        raise ValueError('No pool observations returned for ' + mint)
    dex_names = {r['id']: r.get('attributes', {}).get('name') for r in payload.get('included', []) if r.get('type') == 'dex'}
    pools = {}
    for row in rows:
        attr = row.get('attributes', {})
        rel = row.get('relationships', {})
        identifiers = {rel.get(side, {}).get('data', {}).get('id') for side in ('base_token', 'quote_token')}
        if f'solana_{mint}' not in identifiers:
            raise ValueError('Pool has no matching Solana token relationship')
        address = str(attr.get('address') or '')
        reserve = number(attr.get('reserve_in_usd'))
        if not MINT.fullmatch(address) or reserve is None or reserve <= 0:
            continue
        if address in pools:
            continue
        dex = rel.get('dex', {}).get('data', {}).get('id') or 'unknown'
        volume = number((attr.get('volume_usd') or {}).get('h24'))
        pools[address] = {'address': address, 'name': attr.get('name') or address, 'dexId': dex,
                          'dex': dex_names.get(dex) or dex, 'reserveUsd': reserve,
                          'volume24hUsd': volume if volume is not None and volume >= 0 else None,
                          'sourceUrl': 'https://www.geckoterminal.com/solana/pools/' + address, 'apiUrl': api_url}
    if not pools:
        raise ValueError('No valid positive-reserve pools for ' + mint)
    return sorted(pools.values(), key=lambda row: (-row['reserveUsd'], row['address'])), len(rows) - len(pools)


def collect():
    pro, demo = os.getenv('COINGECKO_PRO_API_KEY'), os.getenv('COINGECKO_DEMO_API_KEY')
    host = 'https://pro-api.coingecko.com/api/v3' if pro else 'https://api.coingecko.com/api/v3'
    headers = {'x-cg-pro-api-key': pro} if pro else ({'x-cg-demo-api-key': demo} if demo else {})
    onchain = host + '/onchain' if headers else 'https://api.geckoterminal.com/api/v2'
    params = urlencode({'ids': ','.join(row[0] for row in BASKET), 'vs_currency': 'usd', 'sparkline': 'false'})
    market_url = host + '/coins/markets?' + params
    receipts = []
    markets = {row['id']: row for row in read_json(market_url, headers, receipts)}
    tokens = []
    for i, (coin_id, symbol, name, mint) in enumerate(BASKET):
        if i:
            time.sleep(16)  # Stay below the advertised public limit, leaving shared-IP headroom.
        market = markets.get(coin_id)
        if not market or number(market.get('current_price')) is None or str(market.get('symbol','')).upper() != symbol:
            raise ValueError(f'Missing or mismatched CoinGecko market for {symbol}')
        api = f'{onchain}/networks/solana/tokens/{mint}/pools?include=dex&page=1'
        payload = read_json(api, headers, receipts)
        pools, skipped = pool_rows(payload, mint, api)
        print(f'{symbol}: {len(pools)} observed pools.', flush=True)
        tokens.append({'name': name, 'symbol': symbol, 'address': mint, 'coinId': coin_id,
                       'sourceUrl': 'https://www.geckoterminal.com/solana/tokens/' + mint, 'apiUrl': api,
                       'market': {'priceUsd': number(market['current_price']), 'change24hPct': number(market.get('price_change_percentage_24h')),
                                  'marketCapUsd': number(market.get('market_cap')), 'rank': market.get('market_cap_rank'),
                                  'updatedAt': market.get('last_updated'), 'sourceUrl': 'https://www.coingecko.com/en/coins/' + coin_id, 'apiUrl': market_url},
                       'retrievedAt': receipts[-1]['retrievedAt'], 'excludedPoolRows': skipped, 'pools': pools})
    return {'schemaVersion': 1, 'asOf': receipts[-1]['retrievedAt'], 'network': 'solana',
            'methodology': {'selection': "Eight fixed Solana mints. For each mint we take the provider's first page (up to 20 pools), ranked using 24-hour volume and liquidity, then sort those observed pools by USD reserves. Pools outside the page can change the shares and rankings.",
                            'reserve': 'Whole-pool reserve on both sides, not token-side inventory or executable depth.',
                            'scope': 'A pool can appear in two token observations. Never sum token-level totals as network TVL.',
                            'tokenRegistry': 'https://tokens.coingecko.com/solana/all.json', 'poolApiBase': onchain},
            'tokens': tokens, 'sources': receipts}


def atomic_json(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False) + '\n'
    with tempfile.NamedTemporaryFile('w', encoding='utf-8', newline='\n', dir=path.parent, delete=False) as handle:
        name = handle.name
        try:
            handle.write(raw)
            handle.flush()
            os.fsync(handle.fileno())
        except BaseException:
            handle.close()
            os.unlink(name)
            raise
    try:
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'data' / 'latest.json')
    args = parser.parse_args()
    try:
        report = collect()
        atomic_json(args.output, report)
    except (ValueError, OSError, RuntimeError, KeyError) as exc:
        sys.exit(f'No edition published: {exc}')
    print(f'{report["asOf"]}: {len(report["tokens"])} tokens, {sum(len(t["pools"]) for t in report["tokens"])} pool observations.')


if __name__ == '__main__':
    main()
