import { inflateSync } from "node:zlib";

// AWS GLO-30 한국 영역의 원해상도 IFD만 지원한다.
export function tileName(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !(lat >= 30 && lat < 44 && lon >= 122 && lon < 134)) throw Error("outside probe area");
  return `Copernicus_DSM_COG_10_N${String(Math.floor(lat)).padStart(2, "0")}_00_E${String(Math.floor(lon)).padStart(3, "0")}_00_DEM`;
}

export function parseHeader(buf) {
  if (buf.length < 8) throw Error("short TIFF header");
  if (buf.readUInt32LE(0) !== 0x002a4949) throw Error("expected little-endian TIFF");
  const start = buf.readUInt32LE(4);
  if (start + 2 > buf.length || start + 2 + buf.readUInt16LE(start) * 12 > buf.length) throw Error("short TIFF directory");
  const tags = new Map();
  for (let i = 0; i < buf.readUInt16LE(start); i++) {
    const p = start + 2 + i * 12;
    const tag = buf.readUInt16LE(p), type = buf.readUInt16LE(p + 2);
    const count = buf.readUInt32LE(p + 4);
    if (tag === 42113) throw Error("explicit NoData unsupported");
    const size = { 3: 2, 4: 4, 12: 8 }[type];
    if (!size) continue;
    const offset = count * size <= 4 ? p + 8 : buf.readUInt32LE(p + 8);
    if (offset + size * count > buf.length) throw Error("short TIFF header");
    tags.set(tag, Array.from({ length: count }, (_, j) =>
      size === 8 ? buf.readDoubleLE(offset + j * size) : buf.readUIntLE(offset + j * size, size)));
  }
  const val = tag => tags.get(tag)?.[0];
  const keys = tags.get(34735);
  const geo = id => keys?.find((key, i) => i >= 7 && i % 4 === 3 && keys[i - 3] === id && keys[i - 2] === 0 && keys[i - 1] === 1);
  // PixelIsPoint. The tie point is already the sample centre.
  if (geo(1025) !== 2 || geo(2048) !== 4326 || val(256) !== 3600 || val(257) !== 3600 ||
      val(258) !== 32 || val(259) !== 8 || val(277) !== 1 || val(317) !== 3 || val(339) !== 3 ||
      val(322) !== 1024 || val(323) !== 1024 || tags.get(324)?.length !== 16 ||
      tags.get(325)?.length !== 16) throw Error("unsupported GLO-30 layout");
  const [dx, dy] = tags.get(33550) ?? [];
  const [i, j, , west, north] = tags.get(33922) ?? [];
  if (!Number.isFinite(west) || !Number.isFinite(north) || i !== 0 || j !== 0 || ![dx, dy].every(s => Math.abs(s - 1/3600) <= 1e-12)) throw Error("unexpected GLO-30 scale");
  return { west, north, dx, dy, offsets: tags.get(324), lengths: tags.get(325) };
}

// TIFF Predictor 3: horizontal differences run across the four byte planes.
export function decodeRow(raw, width, row) {
  const bytes = Buffer.from(raw.subarray(row * width * 4, (row + 1) * width * 4));
  if (bytes.length !== width * 4) throw Error("short float row");
  for (let i = 1; i < bytes.length; i++) bytes[i] += bytes[i-1];
  const pixel = Buffer.alloc(4);
  return Array.from({ length: width }, (_, x) => {
    for (let k = 0; k < 4; k++) pixel[k] = bytes[k * width + x];
    const value = pixel.readFloatBE();
    return Number.isFinite(value) ? value : null;
  });
}

export function decodeBlock(bytes) {
  const size = 1024 * 1024 * 4;
  const raw = inflateSync(bytes, { maxOutputLength: size });
  if (raw.length !== size) throw Error("short GLO-30 block");
  return raw;
}

export function terrainAngle(d, observer, height, k = 0.13) {
  if (![d, observer, height, k].every(Number.isFinite) || d <= 0 || k >= 1)
    throw Error("invalid geometry");
  const r = 6371000 / (1 - k), a = d / r;
  return Math.atan2((r + height) * Math.cos(a) - r - observer,
    (r + height) * Math.sin(a)) * 180 / Math.PI;
}

export const root = "https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com";

export async function readRange(url, start, size) {
  const end = start + size - 1;
  const response = await fetch(url, {
    headers: { Range: `bytes=${start}-${end}`, "Accept-Encoding": "identity" },
    signal: AbortSignal.timeout(30000),
  });
  const range = response.headers.get("content-range");
  const total = Number(range?.split("/")[1]);
  if (response.status !== 206 || !Number.isSafeInteger(total) || total <= end ||
      range !== `bytes ${start}-${end}/${total}`) {
    await response.body?.cancel();
    throw Error(`invalid range: ${response.status} ${range}`);
  }
  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.length !== size) throw Error("short range");
  return { buf, total };
}

export function decodeBlockFloat32(bytes) {
  const raw = decodeBlock(bytes);
  const out = new Float32Array(1024 * 1024);
  const bits = new Uint32Array(out.buffer);
  for (let row = 0; row < 1024; row++) {
    const p = row * 4096;
    for (let i = p + 1; i < p + 4096; i++) raw[i] += raw[i-1];
    for (let x = 0; x < 1024; x++) {
      const i = p + x;
      bits[row * 1024 + x] = raw[i] << 24 | raw[i+1024] << 16 | raw[i+2048] << 8 | raw[i+3072];
    }
  }
  return out;
}

export async function tileLists() {
  async function list(url, prefix) {
    const r = await fetch(url + "/tileList.txt", { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw Error("tile list HTTP " + r.status);
    const rows = (await r.text()).trim().split(/\s+/);
    if (rows.length < 20000 || rows.some(s => !s.startsWith(prefix))) throw Error("invalid tile list");
    return new Set(rows.map(s => s.replace("COG_30_", "COG_10_")));
  }
  const [tiles, land] = await Promise.all([
    list(root, "Copernicus_DSM_COG_10_"),
    list(root.replace("30m.", "90m."), "Copernicus_DSM_COG_30_"),
  ]);
  return { tiles, land };
}

// Integer arcsecond grid. PixelIsPoint tiles include their north and west edges.
export function gridPoint(x, y) {
  const west = Math.floor(x / 3600), north = Math.ceil(y / 3600);
  return { west, north, col: x - west * 3600, row: north * 3600 - y };
}

const zero = new Float32Array(1024 * 1024);
export function createDem({ tiles, land, range = readRange, limit = 128 }) {
  const headers = new Map(), blocks = new Map();
  const flags = new Set();
  const stats = { tiles: 0, ocean: 0, blocks: 0, sparse: 0, sparseInHeaders: 0, bytes: 0 };
  function cached(map, key, load, max = Infinity) {
    if (map.has(key)) return map.get(key);
    const task = load();
    if (map.size >= max) map.delete(map.keys().next().value);
    map.set(key, task);
    task.catch(() => { if (map.get(key) === task) map.delete(key); });
    return task;
  }
  function header(west, north) {
    const tile = tileName(north-1, west);
    return cached(headers, tile, async () => {
      if (!tiles.has(tile)) {
        if (land?.has(tile)) throw Error("unavailable land tile " + tile);
        flags.add("oceanTile");
        stats.ocean++;
        return null;
      }
      const url = `${root}/${tile}/${tile}.tif`;
      const { buf, total } = await range(url, 0, 16384);
      const h = parseHeader(buf);
      if (h.west !== west || h.north !== north) throw Error("wrong DEM tile " + tile);
      stats.tiles++;
      stats.bytes += buf.length;
      stats.sparseInHeaders += h.lengths.filter((n,i) => !n && !h.offsets[i]).length;
      return { ...h, url, total };
    });
  }
  function block(west, north, id) {
    return cached(blocks, [west,north,id].join("/"), async () => {
      const h = await header(west, north);
      if (!h) return zero;
      const start = h.offsets[id], size = h.lengths[id];
      if (size === 0 && start === 0) {
        stats.sparse++;
        flags.add("sparseZero");
        return zero;
      }
      if (!size || !start || size > 5 * 1024 * 1024 || start + size > h.total) throw Error("invalid block");
      const { buf, total } = await range(h.url, start, size);
      if (total !== h.total) throw Error("tile changed");
      const data = decodeBlockFloat32(buf);
      stats.bytes += size;
      stats.blocks++;
      return data;
    }, limit);
  }
  async function point(x, y) {
    const { west, north, col, row } = gridPoint(x,y);
    const data = await block(west, north, (row >> 10)*4 + (col >> 10));
    return data[(row % 1024)*1024 + col % 1024];
  }
  return { point, block, stats, flags };
}
