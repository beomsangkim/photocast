import { fetchKim, fetchKimWind, utcHour } from "../scripts/kim.mjs";

const hour = 3600000;
const cycle = 6 * hour;
const cache = new Map();

export function kimWindow(date, period, now) {
  const day = Date.parse(date + "T00:00:00+09:00");
  const today = Math.floor((now + 9 * hour) / (24 * hour)) * 24 * hour - 9 * hour;
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(day) ||
      day < today || day > today + 48 * hour || !["am","pm"].includes(period)) return null;
  const start = day + (period === "am" ? 3 : 12) * hour;
  // 이미 지난 일출·일몰에는 첫 예보 시각보다 앞선 발표분을 사용한다.
  const issue = Math.min(Math.floor(now / cycle) * cycle - cycle, Math.floor((start - 1) / cycle) * cycle);
  return { issue, times: [0, 3, 6, 9].map(h => start + h * hour) };
}

export default async function handler(req, res) {
  const send = (status, data) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(data));
  };
  if (req.method !== "GET") return send(405, {});
  const q = new URL(req.url, "http://localhost").searchParams;
  const lat = Number(q.get("lat")), lon = Number(q.get("lon"));
  const window = kimWindow(q.get("date"), q.get("period"), Date.now());
  if (!window || !(lat >= 32 && lat <= 44 && lon >= 123 && lon <= 133)) return send(400, {});
  const key = process.env.KMA_HUB_AUTH_KEY?.trim();
  if (!key) return send(503, {});
  const { issue, times } = window;
  const point = { lat: lat.toFixed(4), lon: lon.toFixed(4) };
  function cached(time, wind) {
    const id = [point.lat, point.lon, issue, time, wind].join("/");
    if (!cache.has(id)) {
      if (cache.size >= 128) cache.delete(cache.keys().next().value);
      const task = wind ? fetchKimWind(point, issue, time, key) : fetchKim(point, utcHour(issue), times, key);
      cache.set(id, task.catch(error => {
        cache.delete(id);
        throw error;
      }));
    }
    return cache.get(id);
  }
  try {
    if (q.has("windHour")) {
      const center = Number(q.get("windHour"));
      const at = Date.parse(q.get("date") + "T00:00:00+09:00") + center * hour;
      if (!Number.isInteger(center) || at - hour < times[0] || at + hour > times.at(-1)) return send(400, {});
      const results = await Promise.allSettled([-1, 0, 1].map(d => cached(at + d * hour, true)));
      const samples = results.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
      if (!samples.length) throw results[0].reason;
      return send(200, { issue, samples });
    }
    const samples = await cached(times[0], false);
    send(200, { issue, samples });
  } catch (e) {
    send(e.status === 403 ? 403 : 502, {});
  }
}
