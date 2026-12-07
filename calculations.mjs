/** Pure calculations. All reserve amounts are pool-wide reported USD values. */
export function analyseToken(token) {
  const addresses = new Set();
  let excluded = Number.isInteger(token.excludedPoolRows) && token.excludedPoolRows > 0 ? token.excludedPoolRows : 0;
  const pools = [];
  for (const pool of Array.isArray(token.pools) ? token.pools : []) {
    const amount = typeof pool.reserveUsd === 'number' ? pool.reserveUsd : typeof pool.reserveUsd === 'string' && pool.reserveUsd.trim() ? Number(pool.reserveUsd) : NaN;
    const address = typeof pool.address === 'string' ? pool.address.trim() : '';
    if (!address || addresses.has(address) || !Number.isFinite(amount) || amount <= 0) { excluded++; continue; }
    addresses.add(address);
    pools.push({ ...pool, address, reserveUsd: amount });
  }
  pools.sort((a, b) => b.reserveUsd - a.reserveUsd || a.address.localeCompare(b.address));
  const total = pools.reduce((sum, pool) => sum + pool.reserveUsd, 0);
  if (!Number.isFinite(total)) throw new Error('Pool reserve sum exceeds the numeric range.');
  const top = pools[0]?.reserveUsd || 0;
  const shares = pools.map(pool => total ? pool.reserveUsd / total : 0);
  const hhi = shares.reduce((sum, share) => sum + share ** 2, 0);
  const venues = new Map();
  for (const pool of pools) {
    const key = pool.dexId || pool.dex || 'unknown';
    const venue = venues.get(key) || { id:key, name:pool.dex || key, reserves:0 };
    venue.reserves += pool.reserveUsd; venues.set(key,venue);
  }
  const dominantDex = [...venues.values()].sort((a,b)=>b.reserves-a.reserves||a.id.localeCompare(b.id))[0] || null;
  return { ...token, pools, excluded, total, topShare: total ? top / total : 0, remaining: total - top, hhi, effectivePools: hhi ? 1 / hhi : 0, dominantDex, dexShare:total && dominantDex ? dominantDex.reserves / total : 0, withoutDominantDex:dominantDex ? total-dominantDex.reserves : 0 };
}

export function analyseSnapshot(snapshot) {
  if (!snapshot || snapshot.network !== 'solana' || !Array.isArray(snapshot.tokens) || !Number.isFinite(Date.parse(snapshot.asOf))) throw new Error('Snapshot must have the Solana network, a valid timestamp, and a token list.');
  const tokens = snapshot.tokens.map(analyseToken);
  const validTokens = tokens.filter(token => token.total > 0);
  const shares = validTokens.map(token => token.topShare).sort((a,b) => a-b);
  const middle = Math.floor(shares.length / 2);
  const median = shares.length ? (shares.length % 2 ? shares[middle] : (shares[middle - 1] + shares[middle]) / 2) : 0;
  return { tokens, validTokens, median, uniquePools: new Set(tokens.flatMap(token => token.pools.map(pool => pool.address))).size, concentrated: validTokens.filter(token => token.topShare > .5).length, excluded: tokens.reduce((sum, token) => sum + token.excluded, 0) };
}

export function freshness(asOf, now = Date.now()) {
  const timestamp = Date.parse(asOf);
  if (!Number.isFinite(timestamp)) return { stale: true, future: false, ageHours: null };
  const ageHours = (now - timestamp) / 3600000;
  return { stale: ageHours > 24, future: ageHours < -.0833333, ageHours: Math.max(0, ageHours) };
}

export function csvCell(value) {
  const string = String(value ?? '');
  // Spreadsheet formula protection applies to source-provided text.
  const safe = typeof value === 'string' && /^[=+\-@\t\r]/.test(string) ? `'${string}` : string;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function snapshotCsv(snapshot, tokens) {
  const rows = [['as_of_utc','network','token_symbol','token_address','pool_address','pool_name','dex','dex_id','reported_pool_reserves_usd','reported_pool_volume_24h_usd','share_of_observed_reserves','largest_pool','source_url','market_price_usd','market_change_24h_pct','market_updated_at','market_source_url']];
  for (const token of tokens) for (const [index,pool] of token.pools.entries()) rows.push([snapshot.asOf,snapshot.network,token.symbol,token.address,pool.address,pool.name,pool.dex,pool.dexId,pool.reserveUsd,pool.volume24hUsd,pool.reserveUsd/token.total,index===0,pool.sourceUrl,token.market?.priceUsd,token.market?.change24hPct,token.market?.updatedAt,token.market?.sourceUrl]);
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}
