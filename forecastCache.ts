import { kst, load, type Data, type Place } from "./forecast";

export const hour = 3_600_000;
// 정리한 예보의 제공처, 모델, 변수, 기간 또는 형식이 바뀌면 버전을 올린다.
const storageKey = "photocast:open-meteo:gfs+ukmo+cams:4d:v4";
type Entry = { stamp: number; days: Data[string] };
const key = (p: Place) => [p.lat, p.lon].join(",");
const cache = new Map<string, Entry>();

function valid(entry: Entry) {
  return Number.isFinite(entry?.stamp) && entry.stamp <= Date.now() &&
    !!entry.days?.[kst()] && Object.values(entry.days).every((rows) =>
      Array.isArray(rows) && rows.every((pair) => pair === null || Object.values(pair).every((w) =>
        w && [w.low, w.mid, w.high, w.wind, w.rain].every(Number.isFinite) &&
        [w.total, w.dni, w.visibilityKm, w.temperature, w.dewPoint, w.aod].every(
          (n) => n === null || Number.isFinite(n),
        )
      )),
    );
}

try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
  for (const [id, entry] of Object.entries<Entry>(saved)) {
    if (valid(entry)) cache.set(id, entry);
  }
} catch {
  // 저장소 접근이 제한된 브라우저에서도 메모리 캐시는 사용한다.
}

export function snapshot(places: Place[]) {
  const data: Data = Object.create(null);
  const stamps: Record<string, number> = Object.create(null);
  for (const p of places) {
    const entry = cache.get(key(p));
    if (!entry?.days[kst()]) continue;
    data[p.name] = entry.days;
    stamps[p.name] = entry.stamp;
  }
  return { data, stamps };
}

export async function updateForecast(places: Place[], signal: AbortSignal) {
  const data = await load(places, signal);
  signal.throwIfAborted();
  const stamp = Date.now();
  let missing = false;
  for (const p of places) {
    const days = data[p.name];
    if (!days?.[kst(stamp)]?.length) {
      missing = true;
      continue;
    }
    cache.delete(key(p));
    cache.set(key(p), { stamp, days });
  }
  while (cache.size > 32) cache.delete(cache.keys().next().value!);
  try {
    localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(cache)));
  } catch {
    // 저장 공간이 부족해도 이번 조회 결과는 유지한다.
  }
  return missing;
}
