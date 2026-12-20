import { Atmosphere, Body, Equator, Horizon, KM_PER_AU, Observer, Refraction,
  SearchHourAngle, SearchRiseSet } from "astronomy-engine";
import { sampleHorizon } from "./horizon.mjs";

const rad = Math.PI / 180;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Keep the full correction below the geometric horizon. Taper the density
// adjustment over the first degree to avoid an artificial second sunset.
export function apparentAltitude(geometric, density) {
  const t = clamp(geometric, 0, 1);
  const weight = t*t*(3-2*t);
  return geometric + Refraction("normal", geometric) * (1 + weight*(density-1));
}

// Normalize the solar disk to radius 1. The ridge is linear between adjacent
// h1 samples. Split at its circle intersections, then integrate each chord.
function segmentArea(left, right, y0, y1) {
  if (Math.min(y0,y1) >= 1) return 0;
  const root = x => Math.sqrt(Math.max(0, 1-x*x));
  const integral = x => (x*root(x) + Math.asin(x))/2;
  if (Math.max(y0,y1) <= -1) return 2*(integral(right)-integral(left));
  const slope = (y1-y0)/(right-left), offset = y0-slope*left;
  const norm = 1+slope*slope;
  const delta = Math.sqrt(Math.max(0, norm-offset*offset));
  let start = left, area = 0;
  for (const end of [(-slope*offset-delta)/norm, (-slope*offset+delta)/norm, right]) {
    if (end <= start || end > right) continue;
    const x = (start+end)/2, y = slope*x+offset;
    const half = integral(end)-integral(start);
    if (y <= -root(x)) area += 2*half;
    else if (y < root(x)) area += half-y*(end-start);
    start = end;
  }
  return area;
}

// Null indicates incomplete terrain anywhere across the disk.
export function diskFraction(profile, { alt, az, radius }) {
  if (![alt,az,radius].every(Number.isFinite) || radius <= 0 || Math.abs(alt)+radius >= 90)
    throw Error("invalid solar disk");
  const span = radius / Math.cos(alt*rad);
  const start = az-span, end = az+span;
  let prev = sampleHorizon(profile,start);
  if (prev === null) return null;
  let left = -1, area = 0;
  for (let i = Math.floor(start*10)+1; ; i++) {
    const angle = Math.min(i/10,end);
    const next = sampleHorizon(profile,angle);
    if (next === null) return null;
    const right = angle === end ? 1 : clamp((angle-az)/span,-1,1);
    if (right > left) area += segmentArea(left,right,(prev-alt)/radius,(next-alt)/radius);
    if (angle === end) break;
    left = right;
    prev = next;
  }
  const f = area/Math.PI;
  return f < 1e-12 ? 0 : f > 1-1e-12 ? 1 : f;
}

// Half-open intervals in Unix milliseconds. Independently locate both
// thresholds even if a narrow partial phase lies between two samples.
export function exposureWindows(start, end, fraction) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw Error("invalid search interval");
  const visible = [], full = [], missing = [];
  const levels = [[visible, f => f !== null && f > 0], [full, f => f === 1], [missing, f => f === null]];
  let prev = fraction(start);
  for (const [list, inside] of levels) if (inside(prev)) list.push({ from:start });
  for (let t = start; t < end;) {
    const next = Math.min(t+1000,end);
    const value = fraction(next);
    for (const [list, inside] of levels) {
      if (inside(prev) === inside(value)) continue;
      let a = t, b = next;
      while (b-a > 50) {
        const mid = Math.floor((a+b)/2);
        if (inside(fraction(mid)) === inside(prev)) a = mid;
        else b = mid;
      }
      if (inside(value)) list.push({ from:b });
      else list.at(-1).to = b;
    }
    t = next;
    prev = value;
  }
  for (const [list, inside] of levels) if (inside(prev)) list.at(-1).to = end;
  return { visible, full, missing, status: missing.length ? "incomplete" : visible.length ? "visible" : "blocked" };
}

export function solarDay(profile, date, { pressurePa, temperatureK } = {}) {
  const start = new Date(date+"T00:00:00+09:00");
  if (!Number.isFinite(+start) || new Date(+start+9*3600000).toISOString().slice(0,10) !== date)
    throw Error("invalid KST date");
  const {lat,lon,groundM,cameraM} = profile;
  if (![lat,lon,groundM,cameraM].every(Number.isFinite) || cameraM < 0 ||
      profile.angles?.length !== 3600) throw Error("invalid horizon profile");
  const reference = new Observer(lat,lon,0);
  const observer = new Observer(lat,lon,groundM+cameraM);
  let density = Atmosphere(observer.height).density;
  if (pressurePa !== undefined || temperatureK !== undefined) {
    if (![pressurePa,temperatureK].every(v => Number.isFinite(v) && v > 0)) throw Error("invalid atmosphere");
    density = pressurePa/101325 * 288.15/temperatureK;
  }
  const event = direction => SearchRiseSet(Body.Sun,reference,direction,start,1)?.date.getTime();
  const rise = event(1), set = event(-1);
  const noon = SearchHourAngle(Body.Sun,observer,0,start).time.date.getTime();
  if (!(rise < noon && noon < set)) throw Error("missing solar reference events");
  const at = ms => {
    const date = new Date(ms);
    const eq = Equator(Body.Sun,date,observer,true,true);
    const {altitude,azimuth} = Horizon(date,observer,eq.ra,eq.dec,undefined);
    const alt = apparentAltitude(altitude,density);
    const radius = Math.asin(695700/(eq.dist*KM_PER_AU))/rad;
    const fraction = diskFraction(profile,{alt,az:azimuth,radius});
    return { geometric:altitude, alt, az:azimuth, radius, fraction };
  };
  function search(from,to,morning) {
    const windows = exposureWindows(from,to,t => at(t).fraction);
    const flags = [...(profile.flags ?? [])];
    if (windows.missing.length) flags.push("incompleteTerrain");
    if (windows.visible.some(w => morning ? w.from === from : w.to === to)) flags.push("outsideSearch");
    const contact = list => {
      if (windows.missing.length || !list.length) return null;
      const t = morning ? list[0].from : list.at(-1).to;
      return t === (morning ? from : to) ? null : t;
    };
    const edge = contact(windows.visible), whole = contact(windows.full);
    if ([edge,whole].some(t => t !== null && at(t).geometric < -1)) flags.push("lowSunRefraction");
    return { ...windows, edge, whole, flags };
  }
  return { rise, set, noon, at,
    morning: search(rise-1800000,noon,true), evening: search(noon,set+1800000,false) };
}
