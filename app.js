import { analyseSnapshot, freshness, snapshotCsv } from './calculations.mjs';

const $ = id => document.getElementById(id);
const state = { snapshot: null, analysis: null, selected: null, expanded: false, stress: false, loading: false };
const money = value => new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',maximumFractionDigits:0}).format(value);
const compact = value => value >= 1e9 ? `$${(value/1e9).toFixed(2)}B` : value >= 1e6 ? `$${(value/1e6).toFixed(2)}M` : value >= 1e3 ? `$${(value/1e3).toFixed(1)}K` : money(value);
const price = value => Number.isFinite(value) ? new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumSignificantDigits:5}).format(value) : '—';
const change = value => Number.isFinite(value) ? `${value>0?'+':''}${value.toFixed(2)}%` : '—';
const pct = value => `${(value*100).toFixed(1)}%`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const safeUrl = url => { try { const parsed = new URL(url); return parsed.protocol === 'https:' ? parsed.href : '#'; } catch { return '#'; } };
const tokenKey = token => token.address || token.symbol;
const utc = timestamp => new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(timestamp))+' UTC';
const sourceLink = (url,label,classes='') => `<a class="${classes}" href="${esc(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${label}<span aria-hidden="true"> ↗</span></a>`;

function notify(message) { $('toast').textContent=message; $('toast').hidden=false; clearTimeout(notify.timer); notify.timer=setTimeout(()=>$('toast').hidden=true,4000); }
function notice(message) { $('notice').textContent=message; $('notice').hidden=!message; }

async function loadSnapshot() {
  if(state.loading) return;
  state.loading=true; $('refresh-button').disabled=true; $('refresh-button').textContent='↻ Reading snapshot…';
  let snapshot, cached=false;
  try {
    const response=await fetch(`data/latest.json?t=${Date.now()}`, {cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!response.ok) throw new Error(`Snapshot request returned ${response.status}.`);
    snapshot=await response.json();
    const analysis=analyseSnapshot(snapshot);
    state.snapshot=snapshot;state.analysis=analysis;
    try { localStorage.setItem('poolproof-snapshot-v1',JSON.stringify(snapshot)); } catch { /* Storage may be disabled. The report remains usable. */ }
  } catch(error) {
    snapshot=null;
    if(state.snapshot) { snapshot=state.snapshot; cached=true; }
    else { try { snapshot=JSON.parse(localStorage.getItem('poolproof-snapshot-v1')); state.analysis=analyseSnapshot(snapshot);state.snapshot=snapshot;cached=true; } catch { snapshot=null; } }
    if(!snapshot) {
      $('snapshot-state').textContent='Snapshot unavailable'; $('snapshot-date').textContent='No saved report';$('status-dot').className='status-dot stale';
      $('hero-insight').textContent='No report data is available. Reload after restoring the published snapshot.';
      $('token-list').innerHTML='<div class="empty-state"><span class="empty-symbol">◌</span><h3>The snapshot could not be loaded</h3><p>Serve this project over HTTP and ensure <code>data/latest.json</code> is available. Then use “Reload snapshot”.</p></div>';
      notice('No numbers are shown because the source snapshot could not be verified.');
    }
  } finally {state.loading=false;$('refresh-button').disabled=false;$('refresh-button').innerHTML='<span aria-hidden="true">↻</span> Reload snapshot';}
  if(snapshot) { renderOverview(cached);renderTokens();renderDetail(); }
}

function renderOverview(cached) {
  const {snapshot,analysis}=state;const age=freshness(snapshot.asOf);
  $('snapshot-state').textContent=cached?'Saved snapshot':age.future?'Timestamp ahead':age.stale?'Snapshot needs refresh':'Published snapshot';
  $('snapshot-date').textContent=utc(snapshot.asOf);$('status-dot').className=`status-dot ${cached||age.stale||age.future?'stale':''}`;
  const warnings=[];
  if(cached)warnings.push('The published file could not be reached. Showing the last saved snapshot; its observation time is unchanged.');
  if(age.stale)warnings.push(`This report is ${Math.floor(age.ageHours)} hours old. Generate a fresh snapshot before relying on current conditions.`);
  if(age.future)warnings.push('The snapshot timestamp is ahead of the current clock. Check its collection time.');
  notice(warnings.join(' '));
  $('hero-value').textContent=analysis.validTokens.length?(analysis.median*100).toFixed(1):'—';$('hero-track').style.width=`${analysis.median*100}%`;
  const strongest=[...analysis.validTokens].sort((a,b)=>b.topShare-a.topShare)[0];
  $('hero-insight').innerHTML=strongest?`<strong>${esc(strongest.symbol)} has ${strongest.pools.length} observed pools.</strong> Its largest holds ${pct(strongest.topShare)} of reserves — the highest share in this cohort. <a id="hero-example" href="#token-detail">Inspect ${esc(strongest.symbol)} ↘</a>`:'No valid positive-reserve pools were returned in this snapshot.';
  $('hero-example')?.addEventListener('click',event=>{event.preventDefault();selectToken(tokenKey(strongest),true);});
  $('token-count').textContent=analysis.tokens.length;$('pool-count').textContent=analysis.uniquePools;$('concentrated-count').textContent=analysis.concentrated;$('excluded-count').textContent=analysis.excluded;
  const atLimit=analysis.tokens.filter(token=>token.pools.length+token.excluded>=20).length;
  $('coverage-summary').textContent=`${atLimit} of ${analysis.tokens.length} tokens reach the first-page limit of 20 returned rows. The provider’s ordering selects that page; valid rows are then sorted locally by reserves. Missing pools can change rankings and reserve shares.`;
  $('edition').textContent=`AS OF ${new Date(snapshot.asOf).toISOString().slice(0,10)} / UTC`;
  $('export-csv').disabled=!analysis.validTokens.length;
  renderMarketObservation();
  if(snapshot.methodology?.selection)$('selection-copy').textContent=snapshot.methodology.selection;
  if(!state.selected||!analysis.tokens.some(token=>tokenKey(token)===state.selected)) state.selected=analysis.validTokens[0]?tokenKey([...analysis.validTokens].sort((a,b)=>b.topShare-a.topShare)[0]):null;
}

function renderMarketObservation() {
  const candidates=state.analysis.validTokens.filter(token=>Number.isFinite(token.market?.change24hPct));
  const observation=$('market-observation');
  if(!candidates.length){observation.hidden=true;return;}
  const standout=[...candidates].sort((a,b)=>Math.abs(b.market.change24hPct)-Math.abs(a.market.change24hPct))[0];
  observation.hidden=false;
  observation.innerHTML=`<span class="observation-label">MARKET MOVE × POOL DEPENDENCY</span><p><strong>${esc(standout.symbol)}</strong> has this cohort’s largest absolute 24h USD price move: <strong class="${standout.market.change24hPct<0?'negative':'positive'}">${change(standout.market.change24hPct)}</strong>. Its largest observed pool holds <strong>${pct(standout.topShare)}</strong> of reserves.</p><button type="button" id="inspect-standout">Inspect ${esc(standout.symbol)} <span aria-hidden="true">↘</span></button><small>Price change: CoinGecko /coins/markets. Reserves: GeckoTerminal by CoinGecko. Descriptive comparison; no causal inference.</small>`;
  $('inspect-standout').addEventListener('click',()=>selectToken(tokenKey(standout),true));
}

function selectToken(key,clearSearch=false) {
  state.selected=key;state.expanded=false;
  if(clearSearch)$('search').value='';
  renderTokens();renderDetail();
  const heading=$('detail-title');
  if(heading){heading.focus({preventScroll:true});$('token-detail').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});}
}

function visibleTokens() {
  const query=$('search').value.toLocaleLowerCase().trim();const sort=$('sort').value;
  return state.analysis.tokens.filter(token=>`${token.symbol} ${token.name} ${token.address}`.toLocaleLowerCase().includes(query)).sort((a,b)=> sort==='symbol'?String(a.symbol).localeCompare(String(b.symbol)):sort==='reserves'?b.total-a.total:sort==='move'?Math.abs(b.market?.change24hPct??0)-Math.abs(a.market?.change24hPct??0):b.topShare-a.topShare);
}

function renderTokens() {
  if(!state.analysis)return;
  const tokens=visibleTokens();$('value-heading').textContent=state.stress?'WITHOUT LARGEST':'TOTAL RESERVES';
  $('primary-legend').textContent=state.stress?'Removed in scenario':'Largest pool';
  $('primary-swatch').classList.toggle('removed-swatch',state.stress);
  if(!tokens.length){$('token-list').innerHTML=`<div class="empty-state"><span class="empty-symbol">⌕</span><h3>${state.analysis.tokens.length?'No matching tokens':'No tokens in this snapshot'}</h3><p>${state.analysis.tokens.length?'Try another symbol, name or token address.':'Check the collector output and publish a new snapshot.'}</p></div>`;return;}
  $('token-list').innerHTML=tokens.map((token,index)=>`<button type="button" class="token-row ${tokenKey(token)===state.selected?'selected':''} ${state.stress?'stressed':''}" data-token="${esc(tokenKey(token))}" aria-pressed="${tokenKey(token)===state.selected}"><span class="token-identity"><span class="token-monogram">${esc(String(token.symbol).slice(0,1))}</span><span><strong>${esc(token.symbol)}</strong><small>${esc(token.name)} <span>· ${token.pools.length} pools</span></small></span></span><span class="pool-bar" aria-label="Largest pool ${pct(token.topShare)} of observed reserves">${token.pools.map((pool,i)=>`<span class="pool-segment segment-${Math.min(i,4)} ${i===0&&state.stress?'excluded-segment':''}" style="width:${pool.reserveUsd/token.total*100}%" title="${esc(pool.name)}: ${pct(pool.reserveUsd/token.total)}"></span>`).join('')}${!token.pools.length?'<span class="no-pools">No valid pools</span>':''}</span><span class="row-market"><span class="mobile-metric-label">USD price / 24h</span><strong>${price(token.market?.priceUsd)}</strong><small class="${(token.market?.change24hPct??0)<0?'negative':'positive'}">${change(token.market?.change24hPct)}</small></span><span class="row-reserves"><span class="mobile-metric-label">${state.stress?'Without largest pool':'Total pool reserves'}</span><strong>${compact(state.stress?token.remaining:token.total)}</strong><small>${state.stress?`${pct(1-token.topShare)} retained`:'reported pool reserves'}</small></span><span class="row-concentration"><span class="mobile-metric-label">Largest pool share</span><strong>${token.total?pct(token.topShare):'—'}</strong><span class="row-arrow" aria-hidden="true">↗</span></span></button>`).join('');
  $('token-list').querySelectorAll('[data-token]').forEach(button=>button.addEventListener('click',()=>selectToken(button.dataset.token)));
}

function renderDetail() {
  const token=state.analysis?.tokens.find(token=>tokenKey(token)===state.selected);const panel=$('token-detail');if(!token||!visibleTokens().some(item=>tokenKey(item)===state.selected)){panel.hidden=true;return;}panel.hidden=false;
  panel.innerHTML=`<div class="detail-header"><div><div class="eyebrow muted">UNDER THE SURFACE</div><h3 id="detail-title" tabindex="-1">${esc(token.symbol)}<span> / ${esc(token.name)}</span></h3></div><div class="detail-actions"><a class="back-comparison" href="#comparison">↑ Back to comparison</a>${sourceLink(token.sourceUrl,'On-chain data provided by GeckoTerminal','detail-source')}</div></div><div class="detail-market-strip"><span>COINGECKO MARKET DATA</span><strong>${price(token.market?.priceUsd)} <small>USD</small></strong><span class="${(token.market?.change24hPct??0)<0?'negative':'positive'}">${change(token.market?.change24hPct)} <small>24h USD price change</small></span>${token.market?.sourceUrl?sourceLink(token.market.sourceUrl,'Data provided by CoinGecko'): '<span>Market data unavailable</span>'}<small>${token.market?.updatedAt&&Number.isFinite(Date.parse(token.market.updatedAt))?`Market observed ${esc(utc(token.market.updatedAt))}`:'Market observation time unavailable'}</small></div><div class="detail-grid"><div class="detail-summary"><p class="detail-label">${state.stress?'REMAINING WITHOUT LARGEST':'TOTAL OBSERVED POOL RESERVES'}</p><div class="detail-amount">${compact(state.stress?token.remaining:token.total)}</div><p class="detail-exact">${money(state.stress?token.remaining:token.total)} USD</p><div class="detail-scenario"><span>Largest pool share</span><strong>${pct(token.topShare)}</strong><span>Without largest pool</span><strong>${compact(token.remaining)}</strong><span>Effective pool count <button class="info-button" type="button" title="1 / sum of squared reserve shares. Equal-sized pools score their actual count; concentration reduces it." aria-label="Effective pool count: one divided by the sum of squared reserve shares">i</button></span><strong>${token.effectivePools.toFixed(2)}</strong></div><div class="dex-dependency"><span>DOMINANT DEX ID</span><strong>${esc(token.dominantDex?.name||'Unavailable')} · ${pct(token.dexShare)}</strong><p>Without this DEX ID: <b>${compact(token.withoutDominantDex)}</b> in observed reserves. Provider variants are separate IDs.</p></div><p class="detail-caution">${token.pools.length===1?'One observed pool. Removing it leaves no observed reserves.':'Pool-wide reserves. Shared pairs can be counted under more than one token.'}</p><div class="address-line"><span>Token address</span><button type="button" id="copy-address" title="Copy full token address">${esc(String(token.address||'Unavailable').slice(0,8))}…${esc(String(token.address||'').slice(-6))} <span aria-hidden="true">⧉</span></button></div></div><div class="pool-ledger"><div class="ledger-heading"><span>POOL / VENUE</span><span>RESERVES / SHARE</span></div>${token.pools.slice(0,state.expanded?undefined:5).map((pool,i)=>`<div class="ledger-row ${i===0&&state.stress?'ledger-excluded':''}"><span class="pool-number">${String(i+1).padStart(2,'0')}</span><div class="pool-description">${sourceLink(pool.sourceUrl,esc(pool.name||pool.address))}<small>${esc(pool.dex||pool.dexId||'Unknown venue')}${i===0?' <span class="largest-label">LARGEST</span>':''}${i===0&&state.stress?' <span class="removed-label">EXCLUDED IN SCENARIO</span>':''}</small></div><div class="pool-values"><strong>${compact(pool.reserveUsd)}</strong><small>${pct(pool.reserveUsd/token.total)}</small></div></div>`).join('')}${token.pools.length>5?`<button type="button" id="expand-pools" class="expand-pools">${state.expanded?'Show top 5 pools':`Show all ${token.pools.length} observed pools`} <span aria-hidden="true">${state.expanded?'−':'+'}</span></button>`:''}<p class="ledger-note">${token.excluded?`${token.excluded} invalid or duplicate pool entries excluded. `:''}${token.retrievedAt&&Number.isFinite(Date.parse(token.retrievedAt))?`Pools retrieved ${esc(utc(token.retrievedAt))}. `:''}Pool links open the public source. Snapshot values can differ from the live page.</p></div></div>`;
  $('expand-pools')?.addEventListener('click',()=>{state.expanded=!state.expanded;renderDetail();});
  panel.querySelector('.info-button')?.addEventListener('click',()=>notify('Effective pool count = 1 ÷ sum of squared reserve shares. Equal-sized pools score their actual count.'));
  $('copy-address').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(token.address);notify('Token address copied.');}catch{notify('Copy unavailable in this browser. Use the source token link.');}});
}

$('refresh-button').addEventListener('click',loadSnapshot);
$('search').addEventListener('input',()=>{renderTokens();renderDetail();});$('sort').addEventListener('change',renderTokens);
$('stress-toggle').addEventListener('click',()=>{state.stress=!state.stress;$('stress-toggle').setAttribute('aria-pressed',String(state.stress));renderTokens();renderDetail();});
$('export-csv').addEventListener('click',()=>{if(!state.snapshot)return;const csv=snapshotCsv(state.snapshot,visibleTokens());const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`poolproof-solana-${state.snapshot.asOf.slice(0,10)}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notify('Pool-level CSV exported for the current token filter.');});
loadSnapshot();
