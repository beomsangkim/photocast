// node --use-env-proxy scripts/check-dem.mjs (Node 24, proxy 환경)
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { Atmosphere, Body, Equator, Horizon, Observer, Refraction, SearchRiseSet } from "astronomy-engine";
import { readRange, root, tileName, parseHeader, decodeBlockFloat32, terrainAngle } from "./dem.mjs";

export const sites = [
  ["정동진", 37.69739, 129.02722],
  ["대관령", 37.67713, 128.71834],
  ["남한산성", 37.47985, 127.1766],
  ["북한산", 37.65863, 126.978],
  ["두물머리", 37.526, 127.311],
  ["한라산", 33.36167, 126.52917],
];
export { readRange };

async function sample(lat, lon) {
  const tile = tileName(lat, lon), url = `${root}/${tile}/${tile}.tif`;
  const begin = performance.now();
  const { buf, total } = await readRange(url, 0, 16384);
  const headerMs = Math.round(performance.now() - begin);
  const h = parseHeader(buf);
  const x = Math.round((lon - h.west) / h.dx), y = Math.round((h.north - lat) / h.dy);
  if (x < 1 || y < 1 || x >= 3599 || y >= 3599) throw Error("neighbourhood outside tile");
  const blocks = new Map(), values = [];
  let bytes = buf.length;
  for (let j = y - 1; j <= y + 1; j++) {
    for (let i = x - 1; i <= x + 1; i++) {
      const id = Math.floor(j / 1024) * 4 + Math.floor(i / 1024);
      if (!blocks.has(id)) {
        const size = h.lengths[id], start = h.offsets[id];
        if (!size || size > 5 * 1024 * 1024 || start + size > total) throw Error("invalid block");
        const data = await readRange(url, start, size);
        if (data.total !== total) throw Error("tile size changed");
        blocks.set(id, decodeBlockFloat32(data.buf));
        bytes += size;
      }
      values.push(blocks.get(id)[(j % 1024)*1024 + i % 1024]);
    }
  }
  const valid = values.filter(Number.isFinite);
  return { tile, total, bytes, headerMs, ms: Math.round(performance.now() - begin),
    count: valid.length, centre: values[4], min: valid.length ? Math.min(...valid) : null,
    max: valid.length ? Math.max(...valid) : null };
}

async function get(url, json = true) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Error(`HTTP ${res.status}`);
  return json ? res.json() : res.text();
}

export async function registeredSpots() {
  const source = await readFile(new URL("../src/Scenes.tsx", import.meta.url), "utf8");
  const spots = [...source.matchAll(/^  \["([^"]+)", "[^"]+", "[^"]+", ([\d.]+), ([\d.]+)\],/gm)];
  if (spots.length !== 15) throw Error("check Scenes.tsx spot list");
  return spots.map(([,name,lat,lon]) => ({ name,lat:+lat,lon:+lon }));
}

async function coverage() {
  const spots = await registeredSpots();
  const tiles = new Set((await get(root + "/tileList.txt", false)).trim().split(/\s+/));
  const names = spots.map(({lat, lon}) => tileName(lat, lon));
  return { spots: spots.length, unique: new Set(names).size,
    missing: spots.filter((_, i) => !tiles.has(names[i])).map(s => s.name) };
}

export function sunrise(lat, lon, height, above = 0, date = "2026-03-20") {
  const observer = new Observer(lat, lon, height);
  const t = SearchRiseSet(Body.Sun, observer, 1, new Date(date + "T00:00+09:00"), 1, above);
  if (!t) throw Error("no sunrise");
  const eq = Equator(Body.Sun, t, observer, true, true);
  const alt = mode => Horizon(t, observer, eq.ra, eq.dec, mode).altitude;
  const density = Atmosphere(height - above).density;
  const observerDensity = Atmosphere(height).density;
  const geometric = alt(undefined);
  const normal = alt("normal") - geometric;
  return { height, above, time: t.date.getTime(), kst: new Date(t.date.getTime() + 9*3600000).toISOString().slice(11,23),
    geometric, normal, riseLift: 34/60 * density, scaled: normal * observerDensity };
}

async function main() {
  const failures = [];
  async function probe(label, fn) {
    try { return await fn(); }
    catch (e) { failures.push([label, e.message, e.cause?.message]); return null; }
  }
  const coverageResult = await probe("tileList", coverage);
  const coords = i => sites.map(s => s[i]).join(",");
  const elevation = await probe("GLO90", async () => {
    const res = await get(`https://api.open-meteo.com/v1/elevation?latitude=${coords(1)}&longitude=${coords(2)}`);
    if (res.elevation?.length !== sites.length || !res.elevation.every(Number.isFinite)) throw Error("invalid elevation");
    return res.elevation;
  });
  const samples = [];
  for (const [i, [name, lat, lon]] of sites.entries()) {
    const data = await probe(name, () => sample(lat, lon));
    const glo90 = elevation?.[i] ?? null;
    samples.push({ name, lat, lon, glo90, ...data,
      delta: data?.centre != null && glo90 != null ? data.centre - glo90 : null });
  }
  const astronomy = [sites[0], sites[5]].map(([name, lat, lon]) => {
    const base = sunrise(lat, lon, 0);
    return { name, runs: [base, sunrise(lat, lon, 1947), sunrise(lat, lon, 1947, 1947)]
      .map(({time, ...s}) => ({ ...s, seconds: (time - base.time) / 1000 })) };
  });
  const seasonal = ["2026-03-20", "2026-06-21", "2026-12-21"].map(date => {
    const [, lat, lon] = sites[5];
    const seconds = (sunrise(lat, lon, 1947, 0, date).time - sunrise(lat, lon, 0, 0, date).time) / 1000;
    return { date, seconds };
  });
  const refraction = [-0.833, -1, -2, -3].map(a => [a, Refraction("normal", a)]);
  const angles = [0.07, 0.13, 0.20].map(k => [k, terrainAngle(50000, 100, 700, k)]);
  console.log(JSON.stringify({ measuredAt: new Date().toISOString(), coverageResult, samples,
    astronomyDate: "2026-03-20", astronomy, seasonal, refraction, angles, failures },
    (key, v) => typeof v === "number" ? Number(v.toFixed(["lat", "lon"].includes(key) ? 5 : 3)) : v, 2));
  if (failures.length || coverageResult?.missing.length || samples.some(s => s.count !== 9)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
