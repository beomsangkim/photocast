import { useEffect, useState } from "react";
import { domestic, grid, type Runs } from "./kma";
import type { Place } from "./forecast";

type State = { runs?: Runs; error?: string; stale?: boolean; shortOnly?: boolean };

export function domesticSchedule(date: string, now: number, refresh: number) {
  const start = Date.parse(date + "T00:00:00+09:00");
  return {
    short: Math.floor((now - 130 * 60000) / 10800000),
    ultra: start > now + 6 * 3600000 ? null : Math.floor((now - 5 * 60000) / 600000),
    refresh,
  };
}

async function requestGrid(query: string, shortOnly: boolean): Promise<State> {
  const res = await fetch("/api/kma?" + query + (shortOnly ? "&shortOnly=1" : ""), {
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 503 || res.status === 404 ||
      !res.headers.get("content-type")?.includes("application/json"))
    return { error: "기상청 예보는 서버와 인증키 설정이 필요해요." };
  const { short, ultra, codes } = await res.json();
  const failure = (name: string, code?: string) =>
    code === "403" ? `기상청 API허브에서 ${name}예보조회 활용신청이 필요해요.`
      : code && `${name} 오류 ${code}`;
  const detail = [failure("단기", codes?.short), failure("초단기", codes?.ultra)]
    .filter(Boolean).join(" ");
  if (!res.ok) return { stale: true, error: "기상청 예보를 갱신하지 못했어요. " + detail };
  return { runs: { short, ultra }, error: detail, shortOnly };
}

type Schedule = ReturnType<typeof domesticSchedule>;
export function createGridLoader() {
  const cache = new Map<string, Schedule & { task: Promise<State> }>();
  return (query: string, schedule: Schedule) => {
    const saved = cache.get(query);
    const { short, ultra, refresh } = schedule;
    if (saved?.short === short && saved.refresh === refresh &&
        (ultra === null || saved.ultra === ultra)) return saved.task;

    const task = requestGrid(query, ultra === null).catch((): State =>
      ({ stale: true, error: "기상청 예보를 갱신하지 못했어요." }));
    if (!saved && cache.size >= 128) cache.delete(cache.keys().next().value!);
    cache.set(query, { ...schedule, task });
    task.then(state => {
      if (!state.runs?.short || (ultra !== null && !state.runs.ultra)) {
        if (cache.get(query)?.task === task) cache.delete(query);
      }
    });
    return task;
  };
}

export function useDomestic(places: Place[], date: string, now: number, refresh: number, enabled: boolean) {
  const [states, set] = useState<Record<string, State>>({});
  const [load] = useState(createGridLoader);
  const { short, ultra } = domesticSchedule(date, now, refresh);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const grids = [...new Set(places.map(p => grid(p.lat, p.lon)))];
    Promise.all(grids.map(q => load(q, { short, ultra, refresh }))).then(results => {
      if (!active) return;
      set(prev => {
        const next: Record<string, State> = {};
        grids.forEach((q, i) => {
          const state = results[i];
          next[q] = state.stale ? { ...state, runs: prev[q]?.runs } : state;
        });
        return grids.every(q => prev[q] === next[q]) && Object.keys(prev).length === grids.length ? prev : next;
      });
    });
    // 진행 중 요청은 다음 장소 목록에서도 재사용하고 이전 목록의 상태 반영만 취소한다.
    return () => { active = false; };
  }, [places, enabled, ultra, short, refresh, load]);
  return states;
}

export function DomesticForecast({ state, date, time }: { state?: State; date: string; time: number }) {
  const runs = state?.runs;
  const row = runs && domestic(runs, date, time);
  return (
    <div className="domestic" role="status">
      {state?.error && <small>{state.error}</small>}
      {!state && "기상청 예보를 조회하고 있어요."}
      {row ? (
        <>
          <b>기상청 {row.label}예보 · {row.hour}</b>
          <p>{row.values}</p>
          <small>{row.base} 발표{!state?.error && (!state.shortOnly && !runs?.ultra ? " · 초단기 조회 실패" : !runs?.short ? " · 단기 조회 실패" : "")}</small>
        </>
      ) : runs && "선택한 시간의 기상청 예보가 없어요."}
    </div>
  );
}
