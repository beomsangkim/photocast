import { useEffect, useState } from "react";
import { clock, cloudLevels, cloudTrend, dir, type Place, type Data } from "./forecast";

type Sample = ReturnType<typeof cloudTrend>["gfs"]["samples"][number];
type WindData = { issue: number; samples: { time: number; flow: Sample["flow"][] }[] };

function wind(flow: Sample["flow"]) {
  if (!flow) return "–";
  if (flow.toward === null) return "무풍";
  return <><span aria-hidden="true" style={{ display: "inline-block", transform: `rotate(${flow.toward}deg)` }}>↑</span>{" "}
    {dir(flow.toward)} {flow.speed.toFixed(1)}</>;
}

function sampleCell({ cover, flow }: Sample) {
  return <td>
    <b>{cover === null ? "–" : cover + "%"}</b>
    <div>{wind(flow)}</div>
  </td>;
}

type KimData = {
  issue: number;
  samples: { time: number; LCDC: number | null; MCDC: number | null; HCDC: number | null }[];
};
type Hours = Data[string][string] | undefined;

const kimCache = new Map<string, { cycle: number; task: Promise<KimData | WindData> }>();

async function requestKim(query: string, permission: string) {
  const res = await fetch("/api/kim?" + query, { signal: AbortSignal.timeout(60000) });
  if (res.status === 403) throw Error(`기상청 API허브의 ${permission} 활용신청을 확인하세요.`);
  if (res.status === 503 || !res.headers.get("content-type")?.includes("application/json"))
    throw Error("KIM 조회에는 기상청 인증키가 설정된 서버가 필요해요.");
  if (!res.ok) throw Error("기상청 KIM 예보를 받지 못했어요.");
  return res.json();
}

// 구름과 바람은 windHour 유무로 구분된다. 접었다가 다시 열 때 진행 중 요청도 공유한다.
export function loadKim(query: string, permission: string, cycle: number) {
  const saved = kimCache.get(query);
  if (saved?.cycle === cycle) return saved.task;
  const task = requestKim(query, permission);
  kimCache.delete(query);
  if (kimCache.size >= 64) kimCache.delete(kimCache.keys().next().value!);
  kimCache.set(query, { cycle, task });
  task.catch(() => {
    if (kimCache.get(query)?.task === task) kimCache.delete(query);
  });
  return task;
}

function useKim<T extends KimData | WindData>(query: string, permission: string, cycle: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    loadKim(query, permission, cycle).then(result => {
      if (active) setData(result as T);
    }, e => {
      if (active) setError(e instanceof Error && e.constructor === Error ? e.message : "KIM 연결을 확인할 수 없어요.");
    });
    return () => { active = false; };
  }, [query, retry, permission, cycle]);
  function reload() {
    kimCache.delete(query);
    setError("");
    setRetry(n => n + 1);
  }
  return { data, error, reload };
}

function KimComparison({ query, cycle, hours, layer }: { query: string; cycle: number; hours: Hours; layer: number }) {
  const { data, error, reload } = useKim<KimData>(query, "태양광 6번", cycle);
  if (error) return <p role="alert">{error} <button onClick={reload}>다시 조회</button></p>;
  if (!data) return <p role="status">기상청 KIM 구름 예보를 조회하고 있어요.</p>;
  const field = (["LCDC", "MCDC", "HCDC"] as const)[layer];
  const { key, name } = cloudLevels[layer];
  const pct = (v?: number) => v == null ? "–" : Math.round(v) + "%";
  return <div className="kim">
    <table>
      <caption>기상청 KIM과 비교 · {name} 운량 · 3시간 간격</caption>
      <thead><tr><th>시각</th><th>KIM 원값</th><th>GFS</th><th>UKMO</th></tr></thead>
      <tbody>{data.samples.map(row => {
        const hour = new Date(row.time + 9 * 3600000).getUTCHours();
        const pair = hours?.[hour];
        return <tr key={row.time}>
          <th scope="row">{clock(hour * 60)}</th>
          <td><b>{row[field] ?? "–"}</b></td>
          <td>{pct(pair?.gfs?.[key])}</td><td>{pct(pair?.ukmo?.[key])}</td>
        </tr>;
      })}</tbody>
    </table>
    <p>KIM 전구모델 · {new Date(data.issue + 9 * 3600000).toISOString().slice(5,16).replace("T"," ")} KST 발표</p>
    <small>KIM은 응답 원값(0~1)으로 표시해요. 단위 확인 전까지 추세와 별점 계산에서 제외해요.</small>
  </div>;
}

function WindTable({ query, cycle, date, layer, gfs, ukmo }: {
  query: string; cycle: number; date: string; layer: number; gfs: { samples: Sample[] }; ukmo: { samples: Sample[] };
}) {
  const { data, error, reload } = useKim<WindData>(query, "수치예보모델 2.2.2", cycle);
  const start = Date.parse(date + "T00:00:00+09:00");
  const partial = data && (data.samples.length < 3 || data.samples.some(s => !s.flow[layer]));
  return <>
    <table>
      <caption>현지 운량(%)과 바람이 향하는 방향 · 풍속(m/s) · KIM은 바람만 표시</caption>
      <thead><tr><th>시각</th><th>KIM</th><th>GFS</th><th>UKMO</th></tr></thead>
      <tbody>{gfs.samples.map((sample, i) => <tr key={sample.time}>
        <th scope="row">{clock(sample.time)}</th>
        <td>{wind(data?.samples.find(s => s.time === start + sample.time * 60000)?.flow[layer])}</td>
        {sampleCell(sample)}{sampleCell(ukmo.samples[i])}
      </tr>)}</tbody>
    </table>
    {data && <small>KIM 바람 · {new Date(data.issue + 9 * 3600000).toISOString().slice(5,16).replace("T"," ")} KST 발표</small>}
    {error || partial ? <p role="alert">{error || "일부 KIM 바람 자료가 없어요."} <button onClick={reload}>바람 다시 조회</button></p>
      : !data && <p role="status">기상청 KIM 바람을 조회하고 있어요.</p>}
  </>;
}

export function CloudMotion({ hours, at, name, place, date, now }: {
  place: Place; date: string; now: number;
  hours: Data[string][string] | undefined; at: number; name: string;
}) {
  const cycle = Math.floor(now / 21600000);
  const [open, setOpen] = useState(false);
  const query = new URLSearchParams({ date, period: at < 720 ? "am" : "pm",
    lat: String(place.lat), lon: String(place.lon) }).toString();
  const [layer, select] = useState(0);
  const { gfs, ukmo, summary } = cloudTrend(hours, at, layer);
  const level = cloudLevels[layer];
  return <details className="rating cloud-motion" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>구름 변화와 이동 방향 · KIM 비교 · {name} {clock(at)} 전후</summary>
    <div className="ray-options" role="group" aria-label="구름 높이">
      {cloudLevels.map((item, i) => <button key={item.key} aria-pressed={layer === i}
        onClick={() => select(i)}>{item.name}</button>)}
    </div>
    {open && <KimComparison key={query + "/" + cycle} cycle={cycle} query={query} hours={hours} layer={layer} />}
    <p aria-live="polite"><b>GFS·UKMO {level.name} 운량 · {summary}</b></p>
    {open && <WindTable key={query + "/" + at + "/" + cycle} cycle={cycle}
      query={query + "&windHour=" + Math.round(at / 60)} date={date} layer={layer}
      gfs={gfs} ukmo={ukmo} />}
    <p>{level.pressure} hPa 기압면의 바람으로 구름 이동 방향을 가늠해요.
      실제 구름 높이와 기압면 높이는 다를 수 있어요. 운량은 구름이 생기거나 사라져도 변해요.</p>
    <small>가장 가까운 정시와 앞뒤 한 시간 · – 자료 없음</small>
  </details>;
}
