import { evaluateWindow } from "./rating";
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
  visibilityKm: number | null;
  temperature: number | null;
  dewPoint: number | null;
  aod: number | null;
};
const models = { gfs: "gfs_global", ukmo: "ukmo_global_deterministic_10km" };
type Model = keyof typeof models;
export type Data = Record<string, Record<string, Partial<Record<Model, Weather>>[]>>;
const keys = [
  "cloud_cover_low",
  "cloud_cover_mid",
  "cloud_cover_high",
  "precipitation",
  "wind_speed_10m",
] as const;
type Forecast = {
  location_id?: number;
  hourly_units: Record<string, string>;
  hourly: { time: string[] } & Partial<Record<`${string}_${string}`, (number | null)[]>>;
};

async function request(url: string, signal: AbortSignal): Promise<Forecast[]> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw Error();
  const raw = await res.json();
  return Array.isArray(raw) ? raw : [raw];
}

function value(row: Forecast, key: `${string}_${string}`, unit: string, index: number) {
  const n = row.hourly?.[key]?.[index];
  return row.hourly_units?.[key] === unit && typeof n === "number" && Number.isFinite(n)
    ? n : null;
}

export async function load(places: Place[], signal: AbortSignal) {
  const query = new URLSearchParams({
    latitude: places.map((p) => p.lat).join(","),
    longitude: places.map((p) => p.lon).join(","),
    timezone: "Asia/Seoul",
    forecast_days: "4", // 모레 23시 이후 계산에 다음 날 0시 값이 필요하다.
  });
  const airQuery = new URLSearchParams(query);
  airQuery.set("hourly", "aerosol_optical_depth");
  query.set("models", Object.values(models).join(","));
  query.set("wind_speed_unit", "ms");
  query.set("hourly", [...keys, "visibility", "temperature_2m", "dew_point_2m"].join(","));
  const [raw, air] = await Promise.all([
    request("https://api.open-meteo.com/v1/forecast?" + query, signal),
    request(
      "https://air-quality-api.open-meteo.com/v1/air-quality?" + airQuery,
      AbortSignal.any([signal, AbortSignal.timeout(4000)]),
    ).catch(() => []),
  ]);
  const data: Data = {};
  places.forEach((p, i) => {
    const row = raw.find((r) => (r.location_id ?? 0) === i);
    if (!row) return;
    const aq = air.find((r) => (r?.location_id ?? 0) === i);
    const aod = new Map<string, number>();
    if (aq && Array.isArray(aq.hourly?.time)) {
      aq.hourly.time.forEach((time, index) => {
        const n = value(aq, "aerosol_optical_depth", "", index);
        if (n !== null && n >= 0) aod.set(time, n);
      });
    }
    const days = (data[p.name] = {} as Data[string]);
    row.hourly.time.forEach((s, j) => {
      const [date, time] = s.split("T");
      const hour = +time.slice(0, 2);
      for (const model of Object.keys(models) as Model[]) {
        const read = (key: string, unit: string) =>
          value(row, `${key}_${models[model]}`, unit, j);
        const required = keys.map((k, index) => read(k, ["%", "%", "%", "mm", "m/s"][index]));
        if (!required.every((n): n is number => Number.isFinite(n))) continue;
        const [low, mid, high, rain, wind] = required;
        if ([low, mid, high].some(n => n < 0 || n > 100) || rain < 0 || wind < 0) continue;
        const meters = read("visibility", "m");
        const pair = ((days[date] ??= [])[hour] ??= {});
        pair[model] = {
          low, mid, high, rain, wind,
          visibilityKm: meters !== null && meters >= 0 ? meters / 1000 : null,
          temperature: read("temperature_2m", "°C"),
          dewPoint: read("dew_point_2m", "°C"),
          aod: aod.get(s) ?? null,
        };
      }
    });
  });
  return data;
}
export function weather(
  p: Place,
  date: string,
  min: number,
  data: Data | null,
  model: Model = "gfs",
): Weather | undefined {
  if (data) {
    const h = Math.floor(min / 60),
      rows = data[p.name]?.[date],
      a = rows?.[h]?.[model],
      b =
        h === 23
          ? data[p.name]?.[kst(Date.parse(date + "T15:00Z"))]?.[0]?.[model]
          : rows?.[h + 1]?.[model];
    if (!a || min % 60 === 0) return a;
    if (!b) return;
    const mix = (x: number, y: number) => x + ((y - x) * (min % 60)) / 60;
    const optional = (x: number | null, y: number | null) =>
      x === null || y === null ? null : mix(x, y);
    return {
      low: mix(a.low, b.low),
      mid: mix(a.mid, b.mid),
      high: mix(a.high, b.high),
      rain: b.rain,
      wind: mix(a.wind, b.wind),
      visibilityKm: optional(a.visibilityKm, b.visibilityKm),
      temperature: optional(a.temperature, b.temperature),
      dewPoint: optional(a.dewPoint, b.dewPoint),
      aod: optional(a.aod, b.aod),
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
    visibilityKm: [24, 14, 8, 5][i],
    temperature: null,
    dewPoint: null,
    aod: [0.1, 0.3, 0.5, 0.6][i],
  };
}
export function plan(
  p: Place,
  date: string,
  sunset: boolean,
  data: Data | null,
  now: number,
) {
  const astro = sky(p, date),
    at = sunset ? astro.set : astro.rise;
  const slots = Array.from({ length: 7 }, (_, i) => at - 30 + i * 10).map(
    (m) => ({
      m, w: weather(p, date, m, data),
      ukmo: data ? weather(p, date, m, data, "ukmo") : undefined,
    }),
  );
  const upcoming = slots.filter((s) => astro.start + s.m * 60000 >= now);
  const past = upcoming.length === 0;
  return { p, astro, at, past, ...evaluateWindow(past ? slots : upcoming, at, data !== null) };
}
