import { terrainAngle } from "./dem.mjs";

const R = 6371000, rad = Math.PI / 180, arc = rad / 3600;
const bins = 3600;

// Bound the enclosing cap with latitude/longitude lines. Lower distance uses
// the minimum cos(latitude) over the block, never the centre of the block.
export function blocksFor(lat, lon, maxM) {
  const dy = maxM / R / rad;
  const dx = Math.asin(Math.sin(dy * rad) / Math.cos(lat * rad)) / rad;
  const blocks = [];
  for (let west = Math.floor(lon-dx); west <= lon+dx; west++) {
    for (let north = Math.ceil(lat-dy); north <= Math.ceil(lat+dy); north++) {
      for (let id = 0; id < 16; id++) {
        const col = id % 4 * 1024, row = (id >> 2) * 1024;
        const x = west * 3600 + col, y = north * 3600 - row;
        const w = Math.min(1024, 3600-col), h = Math.min(1024, 3600-row);
        const a = Math.max(0, x-lon*3600, lon*3600-x-w) * arc;
        const b = Math.max(0, lat*3600-y, y-h-lat*3600) * arc;
        const bound = 2*R*Math.sqrt(Math.sin(b/2)**2 +
          Math.cos(lat*rad)*Math.cos(y*arc)*Math.sin(a/2)**2);
        if (bound <= maxM) blocks.push({ west, north, id, x, y, w, h, bound });
      }
    }
  }
  return blocks.sort((a,b) => a.bound - b.bound);
}

export async function loadBlocks(dem, blocks, concurrency = 6) {
  let index = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (index < blocks.length) {
      const b = blocks[index++];
      b.data = await dem.block(b.west, b.north, b.id);
    }
  }));
  return blocks;
}

export async function inspectOrigin(dem, { lat, lon, groundM, cameraM = 1.5 }) {
  if (![lat,lon,cameraM].every(Number.isFinite) || cameraM < 0 ||
      (groundM !== undefined && !Number.isFinite(groundM))) throw Error("invalid origin");
  const x = Math.round(lon * 3600), y = Math.round(lat * 3600);
  const samples = await Promise.all(Array.from({ length: 9 }, (_, i) =>
    dem.point(x + i % 3 - 1, y + Math.floor(i/3) - 1)));
  if (!samples.every(Number.isFinite)) throw Error("missing origin DEM");
  const centre = samples[4];
  const [min,,q1,,median,,q3,,max] = samples.sort((a,b) => a-b);
  const iqr = q3-q1;
  const outlier = centre < q1-1.5*iqr || centre > q3+1.5*iqr;
  const flags = [];
  if (outlier) flags.push("originOutlier");
  if (min === max) flags.push("possibleWater");
  if (groundM !== undefined) flags.push("manualGround");
  return { centre, median, min, max, q1, q3, iqr, outlier, flags, groundM: groundM ?? centre,
    cameraM, observerM: (groundM ?? centre) + cameraM };
}

// Project a spherical surface point onto the local east/north basis.
// The chord's horizontal component gives surface distance after asin.
function project(sin0, cos0, sinLat, cosLat, sinLon, cosLon) {
  const east = cosLat * sinLon;
  const north = cos0*sinLat - sin0*cosLat*cosLon;
  return { d: R*Math.asin(Math.sqrt(east*east + north*north)), az: Math.atan2(east,north)/rad };
}

export function localPoint(lat, lon, targetLat, targetLon) {
  const dl = (targetLon-lon)*rad;
  const { d, az } = project(Math.sin(lat*rad), Math.cos(lat*rad), Math.sin(targetLat*rad),
    Math.cos(targetLat*rad), Math.sin(dl), Math.cos(dl));
  return { d, az: (az+360)%360 };
}

// Each native block gets its own 3x3 maximum level. Edge groups may be shorter.
export function maxLevel(b) {
  const stride = Math.ceil(b.w/3);
  const data = new Float32Array(stride * Math.ceil(b.h/3)).fill(-Infinity);
  for (let y = 0; y < b.h; y++) {
    const p = Math.floor(y/3)*stride;
    for (let x = 0; x < b.w; x++) {
      const i = p + Math.floor(x/3);
      data[i] = Math.max(data[i], b.data[y*1024+x]);
    }
  }
  return { ...b, data, step: 3 };
}

function axis(length, step, angle) {
  const values = [];
  for (let i = 0; i < length; i += step) {
    const span = Math.min(step, length-i);
    const a = angle(i + (span-1)/2);
    values.push({ sin: Math.sin(a), cos: Math.cos(a), span });
  }
  return values;
}

// Sweep conservatively bounded rectangles near to far. Off mode visits every cell.
// B must cover every remaining cell and be at least observerM for monotonicity.
export function computeHorizon(blocks, origin, {
  lat, lon, minM = 90, maxM = 100000, k = 0.13, upperM, prune = true,
} = {}) {
  const { observerM } = origin;
  if (![lat,lon,minM,maxM,k,observerM].every(Number.isFinite) || minM <= 0 ||
      maxM <= minM || k >= 1 || (upperM !== undefined && !Number.isFinite(upperM)))
    throw Error("invalid horizon options");
  const B = upperM === undefined ? null : Math.max(upperM, observerM);
  const sin0 = Math.sin(lat*rad), cos0 = Math.cos(lat*rad);
  const angles = new Float64Array(bins).fill(-Infinity), dists = new Float64Array(bins);
  const chunks = [];
  for (const b of blocks) {
    const step = b.step ?? 1, stride = step === 1 ? 1024 : Math.ceil(b.w/step);
    const xs = axis(b.w, step, x => (b.x+x-lon*3600)*arc);
    const ys = axis(b.h, step, y => (b.y-y)*arc);
    if (b.data.length < stride*ys.length) throw Error("short DEM block");
    const group = 48;
    for (let j = 0; j < ys.length; j += group) {
      for (let i = 0; i < xs.length; i += group) {
        const endX = Math.min(xs.length,i+group), endY = Math.min(ys.length,j+group);
        const x = xs[(i+endX)>>1], y = ys[(j+endY)>>1];
        const { d, az } = project(sin0,cos0,y.sin,y.cos,x.sin,x.cos);
        // Manhattan distance along meridian and parallel bounds every cell corner.
        const radius = ((endX-i+endY-j)/2+2)*step*arc*R;
        const bound = Math.max(minM,d-radius);
        if (bound > Math.min(maxM,b.toM ?? Infinity) || d+radius < (b.fromM ?? minM)) continue;
        chunks.push({ b, xs, ys, i, j, endX, endY, stride, d, az, radius, bound });
      }
    }
  }
  chunks.sort((a,b) => a.bound-b.bound);
  let skipped = 0, visited = 0;
  const re = R/(1-k);
  for (const c of chunks) {
    const { b, xs, ys, stride } = c;
    const lo = Math.max(minM,b.fromM ?? 0), hi = Math.min(maxM,b.toM ?? Infinity);
    if (prune && B !== null && c.d > 2*c.radius) {
      const ceiling = terrainAngle(c.bound,observerM,B,k);
      const width = Math.asin(Math.sin(c.radius/R)/Math.sin(c.d/R))/rad;
      let done = true;
      for (let i = Math.floor((c.az-width)*10); i <= Math.ceil((c.az+width)*10); i++) {
        if (angles[(i+bins)%bins] <= ceiling) { done = false; break; }
      }
      if (done) { skipped++; continue; }
    }
    for (let j = c.j; j < c.endY; j++) {
      const y = ys[j];
      for (let i = c.i; i < c.endX; i++) {
        const x = xs[i];
        const { d, az } = project(sin0,cos0,y.sin,y.cos,x.sin,x.cos);
        if (d < lo || d > hi || d === b.toM) continue;
        const height = b.data[j*stride+i];
        if (!Number.isFinite(height)) throw Error("missing DEM height");
        visited++;
        const t = d/re;
        const angle = Math.atan2((re+height)*Math.cos(t)-re-observerM,(re+height)*Math.sin(t))/rad;
        // Circumscribed half-diagonal plus half a bucket. Include north wrap.
        const half = arc*R/2*Math.sqrt((x.span*y.cos)**2 + y.span**2);
        const width = Math.asin(Math.min(1,half/d))/rad * 10 + 0.5;
        const end = Math.floor(az*10+width);
        for (let n = Math.ceil(az*10-width); n <= end; n++) {
          const bin = (n+bins)%bins;
          if (angle > angles[bin] || (angle === angles[bin] && d < dists[bin])) {
            angles[bin] = angle;
            dists[bin] = d;
          }
        }
      }
    }
  }
  const flags = [...origin.flags, "nearExcluded"];
  if (B === null || angles.some(a => a < terrainAngle(maxM,observerM,B,k))) flags.push("maxRangeLimit");
  if (angles.includes(-Infinity)) flags.push("missingBins");
  return { lat, lon, groundM: origin.groundM, cameraM: origin.cameraM, minM, maxM, k, flags,
    angles, dists, visited, skipped };
}

export function encodeHorizon({ angles, dists, visited, skipped, ...meta }) {
  if (angles.length !== bins || dists.length !== bins) throw Error("wrong bin count");
  const a = Buffer.alloc(bins*2), d = Buffer.alloc(bins*2);
  for (let i = 0; i < bins; i++) {
    const missing = angles[i] == null || angles[i] === -Infinity;
    if (!missing && (!Number.isFinite(angles[i]) || Math.abs(angles[i]) > 90 ||
        !Number.isFinite(dists[i]) || dists[i] <= 0)) throw Error("invalid horizon sample");
    a.writeInt16LE(missing ? -32768 : Math.round(angles[i]*100),2*i);
    d.writeUInt16LE(missing ? 0 : Math.min(65535, Math.max(1,Math.round(dists[i]/10))),2*i);
  }
  return { ...meta, version: "h1", datum: "EGM2008", dem: "GLO30-2021", stepDeg: 0.1,
    angles: a.toString("base64"), dists: d.toString("base64") };
}

export function decodeHorizon(data) {
  const a = Buffer.from(data.angles,"base64"), d = Buffer.from(data.dists,"base64");
  if (data.version !== "h1" || data.stepDeg !== 0.1 || a.length !== bins*2 || d.length !== bins*2)
    throw Error("invalid h1");
  const angles = new Float64Array(bins), dists = new Float64Array(bins);
  for (let i = 0; i < bins; i++) {
    const v = a.readInt16LE(i*2), m = d.readUInt16LE(i*2);
    if ((v === -32768) !== (m === 0) || (m && Math.abs(v) > 9000)) throw Error("invalid h1 pair");
    angles[i] = m ? v/100 : -Infinity;
    dists[i] = m*10;
  }
  return { ...data, angles, dists };
}

export function sampleHorizon({ angles }, az) {
  if (!Number.isFinite(az)) throw Error("invalid azimuth");
  const x = ((az*10 % bins) + bins) % bins;
  const i = Math.floor(x), a = angles[i], b = angles[(i+1)%bins];
  if (!Number.isFinite(a)) return null;
  if (x === i) return a;
  return Number.isFinite(b) ? a + (b-a)*(x-i) : null;
}

export function ridgeHeight(angle, d, observerM, k = 0.13) {
  if (!Number.isFinite(angle) || !(d > 0) || d >= 655350) return null;
  const r = R/(1-k), a = angle*rad;
  return (r+observerM)*Math.cos(a)/Math.cos(a+d/r)-r;
}
