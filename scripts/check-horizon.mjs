import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { sites, registeredSpots } from "./check-dem.mjs";
import { createDem, readRange, tileLists, tileName } from "./dem.mjs";
import { blocksFor, loadBlocks, inspectOrigin, computeHorizon, decodeHorizon, maxLevel, encodeHorizon, ridgeHeight } from "./horizon.mjs";

import { solarDay } from "./solar-horizon.mjs";

const solarIndex = process.argv.indexOf("--solar");
const solarDate = solarIndex === -1 ? null : process.argv[solarIndex+1];
if (solarIndex !== -1 && !solarDate) throw Error("expected --solar YYYY-MM-DD");
const dir = process.argv[2];
if (!dir) throw Error("supply a directory outside the repository for benchmark data");
const key = (url, start, size) => join(dir, url.split("/").at(-1) + "." + start + "." + size);
const file = join(dir, "collection.json");

async function collect() {
  await mkdir(dir, { recursive: true });
  const lists = await tileLists();
  const results = [];
  for (const [name, lat, lon] of sites) {
    const totals = {};
    async function range(url, start, size) {
      for (let retry = 0; ; retry++) {
        try {
          const res = await readRange(url, start, size);
          totals[url] = res.total;
          await writeFile(key(url, start, size), res.buf);
          return res;
        } catch (e) {
          if (retry >= 2) throw e;
          console.error("retry", e.message);
        }
      }
    }
    const dem = createDem({ ...lists, range });
    const begin = performance.now();
    const blocks = await loadBlocks(dem, blocksFor(lat,lon,100000));
    const ms = Math.round(performance.now()-begin);
    console.error(name, blocks.length, dem.stats, ms);
    results.push({ name, lat, lon, totals, ms, stats: dem.stats });
    await writeFile(file, JSON.stringify({ date: new Date(), results,
      tiles: [...lists.tiles], land: [...lists.land] }));
  }
}

const liveNear = process.argv.includes("--live-near");
const elapsed = t => Math.round(performance.now()-t);
const round = n => Number(n.toFixed(5));
const saving = (n,total) => round(100*(1-n/total));

function difference(a,b,from = 0,to = 3599) {
  let max = 0, bin = from;
  for (let i = from; i <= to; i++) {
    const diff = Math.abs(a.angles[i]-b.angles[i]);
    if (!Number.isFinite(diff)) throw Error("incomplete horizon");
    if (diff > max) { max = diff; bin = i; }
  }
  return { maxDeg: round(max), az: bin/10 };
}

// Simulate a prebuilt per-tile pack of the required Max blocks. Never use
// the COG average overviews. Count both native bytes and compressed pack bytes.
function packFar(blocks, tiles) {
  const groups = new Map();
  for (const b of blocks) {
    if (b.bound < 15000) continue;
    const tile = tileName(b.north-1,b.west);
    if (!tiles.has(tile)) continue;
    if (!groups.has(tile)) groups.set(tile, []);
    groups.get(tile).push(b);
  }
  return Array.from(groups.values(), group => {
    const data = group.map(b => Buffer.from(maxLevel(b).data.buffer));
    return { group, zip: gzipSync(Buffer.concat(data), { level: 1 }) };
  });
}

async function benchmark(row, lists) {
  const { lat, lon, name, totals } = row;
  const range = async (url, start, size) => {
    const buf = await readFile(key(url,start,size));
    if (buf.length !== size) throw Error("invalid cached response");
    return { buf, total: totals[url] };
  };
  const options = { lat, lon, upperM: 3000 };
  const dem = createDem({ ...lists, range });
  const start = performance.now();
  const blocks = await loadBlocks(dem, blocksFor(lat,lon,100000));
  const origin = await inspectOrigin(dem,options);
  origin.flags.push(...dem.flags);
  const localReadMs = elapsed(start);
  // Validate the bound on all downloaded blocks before allowing early exit.
  let highest = -Infinity;
  for (const b of blocks) {
    for (let i = 0; i < b.data.length; i++) highest = Math.max(highest,b.data[i]);
  }
  if (!Number.isFinite(highest) || highest > options.upperM) throw Error("unverified bound");
  if (solarDate) {
    const clock = ms => ms === null ? null : new Date(ms+9*3600000).toISOString().slice(11,23);
    const runs = [];
    for (const minM of [60,90,100]) {
      const h = computeHorizon(blocks,origin,{ ...options, minM });
      const profile = decodeHorizon(encodeHorizon(h));
      const { rise, set, noon, morning, evening } = solarDay(profile,solarDate);
      runs.push({ minM, rise:clock(rise), noon:clock(noon), set:clock(set),
        morning, evening, first:clock(morning.edge), firstFull:clock(morning.whole),
        lastFull:clock(evening.whole), last:clock(evening.edge) });
    }
    console.error(name, runs[1].first, runs[1].last);
    // Keep every scenario. Never infer a time span from an incomplete half-day.
    function rangeOfEdges(period) {
      const times = runs.map(r => r[period].edge);
      if (times.includes(null)) return null;
      const first = Math.min(...times), last = Math.max(...times);
      return { earliest:clock(first), latest:clock(last), spreadMs:last-first };
    }
    return { name,lat,lon,origin,solarDate,runs,
      cutoffRange: { morning:rangeOfEdges("morning"), evening:rangeOfEdges("evening") } };
  }
  function run(grid, extra) {
    const t = performance.now();
    const h = computeHorizon(grid,origin,{ ...options, ...extra });
    return { h, ms: elapsed(t) };
  }
  const { h: full, ms: exhaustiveMs } = run(blocks, { prune: false });
  const { h, ms: warmMs } = run(blocks);
  const pruned = difference(h,full);
  if (h.angles.some((a,i) => a !== full.angles[i] || h.dists[i] !== full.dists[i]))
    throw Error("pruning changed result");
  const cutoffs = {};
  for (const minM of [60,100]) {
    const alt = run(blocks,{ minM }).h;
    cutoffs[minM] = { east: difference(alt,h,500,1300), west: difference(alt,h,2300,3100) };
  }
  const packStart = performance.now();
  const packs = packFar(blocks,lists.tiles);
  const packMs = elapsed(packStart);
  const restart = performance.now();
  const hybridDem = createDem({ ...lists,range });
  const near = blocksFor(lat,lon,100000).filter(b => b.bound < 15000);
  await loadBlocks(hybridDem,near);
  const nearMs = elapsed(restart);
  const hybrid = [];
  for (const b of near) {
    // Cells in a 3x3 group can be up to ~44 m from its centre.
    // Keep the full group at the join so an off-centre peak cannot fall through.
    hybrid.push({ ...b,toM:15045 }, { ...maxLevel(b),fromM:15000 });
  }
  for (const { group,zip } of packs) {
    const buf = gunzipSync(zip);
    let offset = 0;
    for (const b of group) {
      const len = Math.ceil(b.w/3)*Math.ceil(b.h/3);
      const data = new Float32Array(buf.buffer,buf.byteOffset+offset,len);
      hybrid.push({ ...b,data,step:3,fromM:15000 });
      offset += len*4;
    }
  }
  for (const b of blocks) {
    if (b.bound >= 15000 && !lists.tiles.has(tileName(b.north-1,b.west)))
      hybrid.push({ ...b,step:3,fromM:15000 });
  }
  const hybridReadMs = elapsed(restart);
  const { h: result, ms: hybridMs } = run(hybrid);
  const bytes = hybridDem.stats.bytes + packs.reduce((s,p) => s+p.zip.length,0);
  const requests = hybridDem.stats.blocks + packs.length;
  const json = JSON.stringify(encodeHorizon(h));
  const rays = [60,90,120,240,270,300].map(az => {
    const a = h.angles[az*10], d = h.dists[az*10];
    return { az, deg: round(a), m: Math.round(d), heightM: round(ridgeHeight(a,d,origin.observerM)) };
  });
  const report = { name, lat, lon, origin, highest, ...row.stats, sourceMs: row.ms,
    coldMs: row.ms+warmMs, localReadMs, exhaustiveMs, warmMs, visited: h.visited,
    skipped: h.skipped, flags:h.flags, pruned, cutoffs, rays,
    jsonBytes: Buffer.byteLength(json), gzipBytes: gzipSync(json).length,
    hybrid: { ...difference(h,result), nativeBlocks: hybridDem.stats.blocks, packs: packs.length,
      requests, bytes, blockSavingPct: saving(requests,row.stats.blocks), byteSavingPct: saving(bytes,row.stats.bytes),
      packMs, nearSource: liveNear ? "AWS" : "disk", nearMs, readMs: hybridReadMs,
      warmMs: hybridMs, totalMs: hybridReadMs+hybridMs } };
  console.error(name, warmMs, hybridMs, report.hybrid.maxDeg);
  return report;
}

if (process.argv.includes("--collect")) {
  await collect();
} else if (process.argv.includes("--origins")) {
  const dem = createDem(await tileLists());
  const origins = [];
  for (const spot of await registeredSpots()) {
    origins.push({ ...spot, ...await inspectOrigin(dem,spot) });
  }
  console.log(JSON.stringify({ origins }, null, 2));
} else {
  const { date,results,tiles,land } = JSON.parse(await readFile(file,"utf8"));
  if (results.length !== sites.length) throw Error("incomplete collection");
  const reports = [];
  const lists = { tiles:new Set(tiles), land:new Set(land) };
  for (const row of results) reports.push(await benchmark(row,lists));
  console.log(JSON.stringify({ date, benchmarkedAt: new Date(), reports }, null, 2));
}
