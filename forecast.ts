import { spots } from "./Scenes";
import {
  Body,
  Observer,
  SearchRiseSet,
  Equator,
  Horizon,
  MoonPhase,
  Illumination,
} from "astronomy-engine";
export type Place = { name: string; scene?: string; lat: number; lon: number };
export const defaults = spots.slice(0, 4);
export function kst(t = Date.now()) {
  return new Date(t + 32400000).toISOString().slice(0, 10);
}
export const clock = (m: number) =>
  new Date(m * 60000).toISOString().slice(11, 16);
export const dir = (az: number) =>
  ["북", "북동", "동", "남동", "남", "남서", "서", "북서"][
    Math.round(az / 45) % 8
  ];
export function sky(p: Place, date: string) {
  const start = Date.parse(date + "T00:00:00+09:00"),
    obs = new Observer(p.lat, p.lon, 0);
  function event(body: Body, d: 1 | -1) {
    const t = SearchRiseSet(body, obs, d, new Date(start), 1)?.date.getTime();
    return t === undefined
      ? null
      : Math.min(1439, Math.round((t - start) / 60000));
  }
  function pos(min: number, body: Body) {
    const t = new Date(start + min * 60000),
      eq = Equator(body, t, obs, true, true);
    const { altitude: alt, azimuth: az } = Horizon(
      t,
      obs,
      eq.ra,
      eq.dec,
      "normal",
    );
    return { alt, az };
  }
  function phase(min: number) {
    const t = new Date(start + min * 60000),
      a = MoonPhase(t);
    return {
      f: Illumination(Body.Moon, t).phase_fraction,
      name: [
        "삭",
        "초승달",
        "상현달",
        "차오르는 달",
        "보름달",
        "기우는 달",
        "하현달",
        "그믐달",
      ][Math.round(a / 45) % 8],
    };
  }
  return {
    start,
    pos,
    phase,
    rise: event(Body.Sun, 1)!,
    set: event(Body.Sun, -1)!,
    moonrise: event(Body.Moon, 1),
    moonset: event(Body.Moon, -1),
  };
}
export type Weather = {
  low: number;
  mid: number;
  high: number;
  rain: number;
  wind: number;
};
export type Data = Record<string, Record<string, Weather[]>>;
const keys = [
  "cloud_cover_low",
  "cloud_cover_mid",
  "cloud_cover_high",
  "precipitation",
  "wind_speed_10m",
];
export async function load(places: Place[], signal: AbortSignal) {
  const query = new URLSearchParams({
    latitude: places.map((p) => p.lat).join(","),
    longitude: places.map((p) => p.lon).join(","),
    timezone: "Asia/Seoul",
    forecast_days: "3",
    wind_speed_unit: "ms",
    hourly: keys.join(","),
  });
  const res = await fetch("https://api.open-meteo.com/v1/forecast?" + query, {
    signal,
  });
  if (!res.ok) throw Error();
  const raw = await res.json(),
    data: Data = {};
  places.forEach((p, i) => {
    const h = (Array.isArray(raw) ? raw[i] : raw).hourly;
    const days = (data[p.name] = {} as Data[string]);
    h.time.forEach((s: string, j: number) => {
      const [date, time] = s.split("T"),
        [low, mid, high, rain, wind] = keys.map((k) => h[k]?.[j]);
      if ([low, mid, high, rain, wind].every(Number.isFinite))
        (days[date] ??= [])[+time.slice(0, 2)] = { low, mid, high, rain, wind };
    });
  });
  return data;
}
export function weather(
  p: Place,
  date: string,
  min: number,
  data: Data | null,
): Weather | undefined {
  if (data) {
    const h = Math.floor(min / 60),
      rows = data[p.name]?.[date],
      a = rows?.[h],
      b =
        h === 23
          ? data[p.name]?.[kst(Date.parse(date + "T15:00Z"))]?.[0]
          : rows?.[h + 1];
    if (!a || min % 60 === 0) return a;
    if (!b) return;
    const mix = (x: number, y: number) => x + ((y - x) * (min % 60)) / 60;
    return {
      low: mix(a.low, b.low),
      mid: mix(a.mid, b.mid),
      high: mix(a.high, b.high),
      rain: b.rain,
      wind: mix(a.wind, b.wind),
    };
  }
  const i = Math.max(0, spots.findIndex((x) => x.name === p.name) % 4),
    v = Math.sin(min / 140 + Number(date.slice(-2)));
  return {
    low: [13, 35, 6, 69][i] + 5 * v,
    mid: 33 + 18 * v,
    high: 45 - 17 * v,
    rain: i === 3 && (min < 540 || min >= 900) ? 1 : 0,
    wind: 2 + i + v,
  };
}
// ponytail: local clouds only. Revisit thresholds when comparing multiple forecasts.
export function score(w: Weather) {
  const cloud = Math.max(w.mid, w.high);
  const q =
    4.6 -
    w.low / 24 +
    Math.min(0.4, cloud / 70) -
    Math.max(0, cloud - 65) / 45 -
    w.rain * 2;
  return Math.max(
    1,
    Math.min(w.rain > 0 ? 2 : w.low > 10 ? 4 : 5, Math.round(q)),
  );
}
export function plan(
  p: Place,
  date: string,
  sunset: boolean,
  data: Data | null,
) {
  const astro = sky(p, date),
    at = sunset ? astro.set : astro.rise;
  const slots = Array.from({ length: 7 }, (_, i) => at - 30 + i * 10).map(
    (m) => ({ m, w: weather(p, date, m, data) }),
  );
  const ratings = slots.map((s) => (s.w ? score(s.w) : 0));
  const rating = ratings.includes(0) ? 0 : ratings.slice().sort()[3];
  let first = 0,
    len = 0,
    count = 0;
  ratings.forEach((n, i) => {
    count = n >= rating ? count + 1 : 0;
    if (count > len) {
      len = count;
      first = i - count + 1;
    }
  });
  return {
    p,
    astro,
    at,
    rating,
    w: slots[3].w,
    from: slots[first].m,
    to: slots[first + len - 1].m,
  };
}
