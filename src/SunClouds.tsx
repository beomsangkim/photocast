import { rules } from "./rating";
import { useEffect, useMemo, useState } from "react";
import { Body } from "astronomy-engine";
import { clock, dir, glowCover, glowWindow, loadSunPath, solarRay, weather, type Data, type sky, type Place } from "./forecast";
import { hour } from "./forecastCache";

type Rows = Awaited<ReturnType<typeof loadSunPath>>;
type Entry = { stamp: number; rows: Rows };
const cache = new Map<string, Entry>();
const clouds = (values: Rows[number]["gfs"]) =>
  values.map(n => n === null ? "–" : Math.round(n)).join(" / ");

function comparison(rows: Rows) {
  const pairs = rows.flatMap(({ km, gfs, ukmo }) => gfs.flatMap((a, i) => {
    const b = ukmo[i];
    if (a === null || b === null) return [];
    return [{ km, layer: ["하층", "중층", "상층"][i], gap: Math.abs(Math.round(a) - Math.round(b)) }];
  }));
  const largest = pairs.sort((a, b) => b.gap - a.gap)[0];
  if (!largest) return "같은 거리와 높이에서 비교할 두 모델의 자료가 부족해요.";
  if (!largest.gap) return "두 모델이 함께 제공한 운량은 표시된 값이 같아요.";
  return `전체 구름층을 보면 ${largest.km} km 지점의 ${largest.layer} 운량 차이가 가장 커요(${largest.gap}%p).`;
}

function outlook(a: ReturnType<typeof glowCover>, b: ReturnType<typeof glowCover>) {
  if (!a || !b) return "두 모델을 비교할 자료가 부족해요.";
  if (!a.cover && !b.cover) return "두 모델 모두 이 층에 구름이 없다고 봐요. 하늘의 색 변화에 주목하세요.";
  if (!a.max && !b.max) return "아래 구름이 겹쳐 이 층을 보기 어려울 수 있어요.";
  if (!a.max || !b.max) return "빛을 받을 구름이 보일지 두 예보가 엇갈려요.";
  if (Math.abs(a.cover - b.cover) >= rules.upperGap) return "두 모델 모두 구름을 예보하지만 양이 크게 달라요. 넓게 물들지는 불확실해요.";
  if (a.min && b.min) return "두 예보 모두 아래 구름과 겹치지 않는 부분이 있어요. 빛이 닿으면 구름결이 드러날 수 있어요.";
  return "아래 구름이 겹치는 정도에 따라 색이 보일 수 있어요.";
}

export function SunClouds({ place, date, at: event, astro, name, data, now }: {
  place: Place; date: string; at: number; astro: ReturnType<typeof sky>; name: string; data: Data; now: number;
}) {
  const [offset, setOffset] = useState(0);
  const [target, setTarget] = useState(5);
  const at = event + offset;
  const { alt, az } = useMemo(() => astro.pos(at, Body.Sun, false), [astro, at]);
  const ray = solarRay(alt, target);
  const blocked = target < ray.minKm;
  const id = [place.lat, place.lon, date, at, az].join("/");
  const [open, setOpen] = useState(false);
  const sunset = event === astro.set;
  const windows = useMemo(() => open ? ([5, 10] as const).map(km => {
    const window = glowWindow(astro, sunset, km);
    if (!window) return null;
    const local = (model: "gfs" | "ukmo") => glowCover(weather(place, date, window.mid, data, model), km);
    return { ...window, km, gfs: local("gfs"), ukmo: local("ukmo") };
  }) : [], [open, astro, sunset, place, date, data]);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ id: string; entry: Entry | null }>();
  const entry = result?.id === id ? result.entry : undefined;
  useEffect(() => {
    if (!open) return;
    const saved = cache.get(id);
    if (saved && Date.now() - saved.stamp < hour) {
      setResult({ id, entry: saved });
      return;
    }
    const controller = new AbortController();
    setResult(undefined);
    loadSunPath(place, date, at, az, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]))
      .then(rows => {
        if (controller.signal.aborted) return;
        const result = { rows, stamp: Date.now() };
        if (!cache.has(id) && cache.size >= 64) cache.delete(cache.keys().next().value!);
        cache.set(id, result);
        setResult({ id, entry: result });
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ id, entry: null }); });
    return () => controller.abort();
  }, [open, id, place, date, at, az, retry]);

  return <details className="rating sun-clouds" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{name} 방향 구름 · {dir(az)} {Math.round(az)}° · 40~300 km</summary>
    <h3>{sunset ? "일몰 후 잔광" : "일출 전 여명"} · 구름에 빛이 닿을 수 있는 시간</h3>
    {windows.map(w => {
      if (!w) return null;
      const status = now >= astro.start + (w.to + 1) * 60000 ? "지난 시간"
        : now >= astro.start + w.from * 60000 ? "진행 중" : "";
      const pct = (v: typeof w.gfs) => v ? Math.round(v.cover) + "%" : "자료 없음";
      return <div className="glow" key={w.km}>
        <b>{w.km === 5 ? "중층" : "상층"} {w.km} km · {clock(w.from)}–{clock(w.to)} {status}</b>
        <p>{outlook(w.gfs, w.ukmo)}</p>
        <div>{clock(w.mid)} 현지 운량 · GFS {pct(w.gfs)} / UKMO {pct(w.ukmo)}</div>
        <button aria-pressed={target === w.km && at === w.mid}
          onClick={() => { setTarget(w.km); setOffset(w.mid - event); }}>
          {clock(w.mid)} · {w.km} km 빛 경로 보기
        </button>
      </div>;
    })}
    <p>표시 시간은 가정한 높이에 직사광이 닿을 수 있는 범위예요. 각 구간의 중간 시각에 현지 구름 예보를 비교했어요. 실제 색과 지속 시간은 달라질 수 있어요.</p>
    <h3>시간과 높이별 빛 경로</h3>
    <div className="ray-options" role="group" aria-label="빛 경로 시각">
      {[-15, 0, 15].map(n => <button key={n} aria-pressed={offset === n}
        onClick={() => setOffset(n)}>{n === 0 ? name : n < 0 ? "15분 전" : "15분 후"}</button>)}
    </div>
    <div className="ray-options" role="group" aria-label="촬영지 위의 가상 높이">
      {[0, 5, 10].map(km => <button key={km} aria-pressed={target === km}
        onClick={() => setTarget(km)}>{km ? km + " km 구름" : "해수면"}</button>)}
    </div>
    <p aria-live="polite"><b>{clock(at)} · 태양 중심 고도 {alt.toFixed(2)}°</b><br />
      {blocked ? "지구 그림자에 들어 이 높이에는 태양 중심에서 오는 직사광이 닿지 않아요."
        : "지구 곡률만 고려하면 이 높이까지 햇빛이 닿을 수 있어요."}
      {alt < 0 && <> 이 시각 직사광이 닿을 수 있는 최소 높이는 해발 약 {ray.minKm.toFixed(2)} km예요.</>}
    </p>
    {!blocked && entry && <table className="ray-path">
      <caption>빛이 지나는 높이와 해당 층의 예보 운량</caption>
      <thead><tr><th>거리</th><th>높이 · 층</th><th>GFS</th><th>UKMO</th></tr></thead>
      <tbody>{entry.rows.map(row => {
        const hit = ray.at(row.km);
        if (!hit) return null;
        // 반올림으로 바로 위 층의 경계값처럼 보이지 않도록 한다.
        const limit = [3, 8, Infinity][hit.layer];
        const height = Number(hit.height.toFixed(1)) === limit ? limit + " km 미만" : hit.height.toFixed(1) + " km";
        const cover = (v: number | null) => v === null ? "–" : Math.round(v) + "%";
        return <tr key={row.km}>
          <th scope="row">{row.km} km</th>
          <td>{height} · {["하", "중", "상"][hit.layer]}</td>
          <td>{cover(row.gfs[hit.layer])}</td><td>{cover(row.ukmo[hit.layer])}</td>
        </tr>;
      })}</tbody>
    </table>}
    <p>촬영지 위의 가상 높이에서 태양을 향해 계산했어요. 지형과 대기 굴절을 제외해 표시된 {name} 시각에도 태양 중심은 지평선 아래일 수 있어요.</p>
    <p>하층은 3 km 미만, 중층은 3 km 이상 8 km 미만, 상층은 8 km 이상으로 구분해요. 해당 층의 운량만으로 실제 빛이 가려지는지 알 수 없어 별점에는 반영하지 않아요.</p>
    {entry === undefined ? <p role="status">거리별 예보를 불러오고 있어요.</p>
      : entry === null ? <p role="alert">원거리 예보를 받지 못했어요. <button onClick={() => setRetry(n => n + 1)}>다시 조회</button></p>
      : <>
        <p><b>{comparison(entry.rows)}</b></p>
        <table>
          <caption>{clock(at)} 기준 · 하층 / 중층 / 상층 운량(%)</caption>
          <thead><tr><th>거리</th><th>GFS</th><th>UKMO</th></tr></thead>
          <tbody>{entry.rows.map(row => <tr key={row.km}>
            <th scope="row">{row.km} km</th>
            <td>{clouds(row.gfs)}</td><td>{clouds(row.ukmo)}</td>
          </tr>)}</tbody>
        </table>
        <small>Open-Meteo · {new Date(entry.stamp).toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" })} 조회 · 정시 사이 값은 보간 · – 자료 없음</small>
      </>}
  </details>;
}
