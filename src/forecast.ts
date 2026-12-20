import { precipitation, type Runs } from "./kma";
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
  function pos(min: number, body: Body, refract = true) {
    const t = new Date(start + min * 60000),
      eq = Equator(body, t, obs, true, true);
    const { altitude: alt, azimuth: az } = Horizon(
      t,
      obs,
      eq.ra,
      eq.dec,
      refract ? "normal" : undefined,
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
export const cloudLevels = [
  { key: "low", name: "하층", pressure: 850 },
  { key: "mid", name: "중층", pressure: 500 },
  { key: "high", name: "상층", pressure: 300 },
] as const;

export function airFlow(from: number | null, speed: number | null) {
  if (speed === null || !Number.isFinite(speed) || speed < 0) return null;
  if (speed === 0) return { speed, toward: null };
  if (from === null || !Number.isFinite(from) || from < 0 || from > 360) return null;
  return { speed, toward: (from + 180) % 360 };
}

export type Weather = {
  // 정시 예보에만 보존한다. 각도를 선형 보간하면 북쪽 경계에서 방향이 뒤집힌다.
  flow?: ReturnType<typeof airFlow>[];
  dni?: number | null; // 정시 순간 직달일사량(W/m²). 일출·일몰을 가로질러 보간하지 않는다.
  total?: number | null;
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
  const winds = cloudLevels.flatMap(({ pressure }) =>
    [`wind_direction_${pressure}hPa`, `wind_speed_${pressure}hPa`]);
  query.set("hourly", [...keys, "cloud_cover", "direct_normal_irradiance_instant", "visibility", "temperature_2m", "dew_point_2m", ...winds].join(","));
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
        const total = read("cloud_cover", "%");
        const dni = read("direct_normal_irradiance_instant", "W/m²");
        const meters = read("visibility", "m");
        const pair = ((days[date] ??= [])[hour] ??= {});
        pair[model] = {
          low, mid, high, rain, wind,
          total: total !== null && total >= 0 && total <= 100 ? total : null,
          dni: dni !== null && dni >= 0 ? dni : null,
          flow: cloudLevels.map(({ pressure }) => airFlow(
            read(`wind_direction_${pressure}hPa`, "°"), read(`wind_speed_${pressure}hPa`, "m/s"),
          )),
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
      total: optional(a.total ?? null, b.total ?? null),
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
  runs?: Runs,
  astro = sky(p, date),
) {
  const at = sunset ? astro.set : astro.rise;
  const slots = Array.from({ length: 7 }, (_, i) => at - 30 + i * 10).map(
    (m) => ({
      m, w: weather(p, date, m, data),
      kma: data && runs ? precipitation(runs, date, m) : undefined,
      ukmo: data ? weather(p, date, m, data, "ukmo") : undefined,
    }),
  );
  const upcoming = slots.filter((s) => astro.start + s.m * 60000 >= now);
  const past = upcoming.length === 0;
  return { p, astro, at, past, ...evaluateWindow(past ? slots : upcoming, at, data !== null) };
}

const earthKm = 6371;

// 해발 targetKm에서 태양 중심으로 뻗은 직선. 지구 중심부터 직선까지의
// 최단 거리가 반지름보다 작으면 음의 고도에서 광선 전체가 차단된다.
export function solarRay(alt: number, targetKm: number) {
  const a = alt * Math.PI / 180;
  const minKm = earthKm * (1 / Math.cos(Math.min(0, a)) - 1);
  function at(km: number) {
    if (targetKm < minKm) return null;
    // 지표를 따라 km만큼 이동한 지점의 연직선과 광선의 교점.
    const c = Math.cos(a + km / earthKm);
    if (c <= 0) return null;
    const height = Math.max(0, (earthKm + targetKm) * Math.cos(a) / c - earthKm);
    // Open-Meteo의 명목 고도 구간. 실제 구름의 상단·하단은 알 수 없다.
    const layer = height < 3 ? 0 : height < 8 ? 1 : 2;
    return { height, layer };
  }
  return { minKm, at };
}

// 해가 뜨고 지는 방위각을 따라 구면 대원의 같은 경로를 표본화한다.
export function sunPath(p: Place, az: number) {
  const rad = Math.PI / 180, lat = p.lat * rad, bearing = az * rad;
  return [40, 50, 100, 200, 300].map(km => {
    const d = km / earthKm;
    const y = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(bearing));
    const x = Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(lat), Math.cos(d) - Math.sin(lat) * Math.sin(y));
    return { km, lat: y / rad, lon: p.lon + x / rad };
  });
}

export async function loadSunPath(p: Place, date: string, at: number, az: number, signal: AbortSignal) {
  const path = sunPath(p, az);
  const day = Date.parse(date + "T00:00Z");
  const query = new URLSearchParams({
    latitude: path.map(v => v.lat.toFixed(5)).join(","),
    longitude: path.map(v => v.lon.toFixed(5)).join(","),
    cell_selection: "nearest", timezone: "Asia/Seoul",
    start_date: date, end_date: new Date(day + Math.ceil(at / 60) * 3600000).toISOString().slice(0, 10),
    hourly: "cloud_cover_low,cloud_cover_mid,cloud_cover_high", models: Object.values(models).join(","),
  });
  const raw = await request("https://api.open-meteo.com/v1/forecast?" + query, signal);
  const time = (hour: number) => new Date(day + hour * 3600000).toISOString().slice(0, 16);
  const byLocation = new Map(raw.map(row => [row.location_id ?? 0, row]));
  const h = Math.floor(at / 60);
  const start = time(h), end = time(h + 1);
  const rows = path.map((point, i) => {
    const row = byLocation.get(i);
    const indices = new Map(row?.hourly?.time?.map((t, j) => [t, j]));
    const first = indices.get(start), next = indices.get(end);
    const read = (model: Model, layer: string) => {
      if (!row?.hourly_units) return null;
      const sample = (j: number | undefined) => {
        if (j === undefined) return null;
        const n = value(row, `cloud_cover_${layer}_${models[model]}`, "%", j);
        return n !== null && n >= 0 && n <= 100 ? n : null;
      };
      const a = sample(first);
      if (a === null || at % 60 === 0) return a;
      const b = sample(next);
      return b === null ? null : a + (b - a) * (at % 60) / 60;
    };
    const layers = (model: Model) => ["low", "mid", "high"].map(layer => read(model, layer));
    return { ...point, gfs: layers("gfs"), ukmo: layers("ukmo") };
  });
  if (!rows.some(r => [...r.gfs, ...r.ukmo].some(n => n !== null))) throw Error("원거리 자료 없음");
  return rows;
}

// 일출 전·일몰 후 30분 중 가상 구름 높이에 태양 중심광이 닿는 분 단위 구간.
// 일출·일몰 부근 태양 고도가 단조롭게 변하는 국내 촬영지 기준.
export function glowWindow(astro: ReturnType<typeof sky>, sunset: boolean, km: 5 | 10) {
  const event = sunset ? astro.set : astro.rise;
  const minute = (offset: number) => event + (sunset ? offset : -offset);
  const lit = (offset: number) => solarRay(astro.pos(minute(offset), Body.Sun, false).alt, km).minKm <= km;
  if (!lit(0)) return null;
  let near = 0, far = 31;
  while (far - near > 1) {
    const step = Math.floor((near + far) / 2);
    if (lit(step)) near = step;
    else far = step;
  }
  const edge = minute(near);
  return { from: Math.min(edge, event), to: Math.max(edge, event), mid: minute(Math.floor(near / 2)) };
}

// 해당 층의 구름 중 아래층과 겹치지 않는 면적의 하한과 상한.
// 운량으로 광학 두께나 특정 방향의 발색 확률을 추정하지 않는다.
export function glowCover(w: Weather | undefined, km: 5 | 10) {
  if (!w || ![w.low, w.mid, w.high].every(v => Number.isFinite(v) && v >= 0 && v <= 100)) return null;
  const cover = km === 5 ? w.mid : w.high;
  const below = km === 5 ? [w.low] : [w.low, w.mid];
  return {
    cover,
    min: Math.max(0, cover - below.reduce((a, b) => a + b, 0)),
    max: Math.min(cover, 100 - Math.max(...below)),
  };
}

// 국내 일출·일몰에서 가장 가까운 정시와 앞뒤 한 시간. 반올림한 화면 값과 같은 기준.
export function cloudTrend(hours: Data[string][string] | undefined, at: number, layer: number) {
  const center = Math.round(at / 60);
  const { key } = cloudLevels[layer];
  function series(model: Model) {
    const samples = [center - 1, center, center + 1].map(h => {
      const row = hours?.[h]?.[model];
      const n = row?.[key];
      const cover = n != null && Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : null;
      return { time: h * 60, cover, flow: row?.flow?.[layer] };
    });
    const [a, b, c] = samples.map(s => s.cover);
    const trend = a === null || b === null || c === null ? null
      : b > Math.max(a,c) ? "늘다가 감소" : b < Math.min(a,c) ? "줄다가 증가"
      : a === c ? "변화 없음" : c > a ? "증가" : "감소";
    return { samples, trend };
  }
  const gfs = series("gfs"), ukmo = series("ukmo");
  const summary = !gfs.trend || !ukmo.trend ? "운량 추세 비교 자료 부족"
    : gfs.trend === ukmo.trend ? "두 모델 모두 " + gfs.trend
    : `GFS ${gfs.trend} · UKMO ${ukmo.trend}`;
  return { gfs, ukmo, summary };
}
