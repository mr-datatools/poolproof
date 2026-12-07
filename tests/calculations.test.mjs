import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyseToken, analyseSnapshot, freshness, snapshotCsv, csvCell } from '../calculations.mjs';

test('reserve-weighted concentration, removal, and effective count', () => {
  const token = analyseToken({ pools:[{address:'b',reserveUsd:20},{address:'a',reserveUsd:80}] });
  assert.equal(token.total,100);assert.equal(token.topShare,.8);assert.equal(token.remaining,20);assert.equal(token.pools[0].address,'a');assert.ok(Math.abs(token.effectivePools - 1/.68)<1e-12);
});
test('duplicates, zero, invalid and negative amounts never contaminate denominator', () => {
  const token=analyseToken({pools:[{address:'a',reserveUsd:10},{address:'a',reserveUsd:999},{address:'b',reserveUsd:0},{address:'c',reserveUsd:-2},{address:'d',reserveUsd:Infinity},{address:'e',reserveUsd:'invalid'},{reserveUsd:100}]});
  assert.equal(token.total,10);assert.equal(token.pools.length,1);assert.equal(token.excluded,6);assert.equal(token.remaining,0);assert.equal(token.effectivePools,1);
});
test('missing pools and empty cohort are valid zero-evidence states',()=>{
  assert.equal(analyseToken({}).topShare,0);const result=analyseSnapshot({network:'solana',asOf:'2026-12-07T10:00:00Z',tokens:[]});assert.equal(result.median,0);assert.equal(result.uniquePools,0);
});
test('cross-token reuse is counted once and median excludes empty observations',()=>{
  const result=analyseSnapshot({network:'solana',asOf:'2026-12-07T10:00:00Z',tokens:[{pools:[{address:'a',reserveUsd:50},{address:'b',reserveUsd:50}]},{pools:[{address:'a',reserveUsd:50}]},{pools:[]}]});
  assert.equal(result.median,.75);assert.equal(result.uniquePools,2);assert.equal(result.concentrated,1);assert.equal(result.validTokens.length,2);
});
test('malformed timestamp and overflowing numeric sums fail closed',()=>{
  assert.throws(()=>analyseSnapshot({network:'solana',asOf:'bad',tokens:[]}));assert.throws(()=>analyseToken({pools:[{address:'a',reserveUsd:1e308},{address:'b',reserveUsd:1e308}]}));
});
test('freshness has a strict 24-hour boundary and detects future timestamps',()=>{
  const base=Date.parse('2026-12-07T10:00:00Z');assert.equal(freshness('2026-12-06T10:00:00Z',base).stale,false);assert.equal(freshness('2026-12-06T09:59:59Z',base).stale,true);assert.equal(freshness('2026-12-07T11:00:00Z',base).future,true);
});
test('CSV preserves lineage and quotes source text with formula protection',()=>{
  const source={asOf:'2026-12-07T10:00:00Z',network:'solana'};const tokens=[analyseToken({symbol:'=BAD',address:'mint',pools:[{address:'pool',reserveUsd:10,name:'A,"B"',sourceUrl:'https://example.com'}]})];const csv=snapshotCsv(source,tokens);
  assert.ok(csv.includes("\"'=BAD\""));assert.ok(csv.includes('"A,""B"""'));assert.ok(csv.includes('"mint","pool"'));assert.ok(csv.includes('"1","true"'));
});
test('dominant venue groups several pools by exact DEX identifier',()=>{
  const token=analyseToken({pools:[{address:'a',reserveUsd:40,dexId:'ray',dex:'Raydium'},{address:'b',reserveUsd:35,dexId:'orca',dex:'Orca'},{address:'c',reserveUsd:25,dexId:'orca',dex:'Orca'}]});
  assert.equal(token.topShare,.4);assert.equal(token.dexShare,.6);assert.equal(token.dominantDex.id,'orca');assert.equal(token.withoutDominantDex,40);
});

test('wrong network and boolean reserves are rejected',()=>{
 assert.throws(()=>analyseSnapshot({network:'ethereum',asOf:'2026-12-07T10:00:00Z',tokens:[]}));assert.equal(analyseToken({pools:[{address:'a',reserveUsd:true}]}).total,0);
});
test('CSV retains numeric negative changes while protecting source strings',()=>{
  assert.equal(csvCell(-4.92576),'"-4.92576"');
  assert.equal(csvCell('-x'), '"\'-x"');
  assert.equal(csvCell('=SUM(A1)'), '"\'=SUM(A1)"');
});
