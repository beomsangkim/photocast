import { useEffect, useState } from "react";
import { domestic, grid, type Runs } from "./kma";
import type { Place } from "./forecast";

type State = { runs?: Runs; error?: string; stale?: boolean };

export function useDomestic(places: Place[], now: number, refresh: number, enabled: boolean) {
  const [states, set] = useState<Record<string, State>>({});
  // 초단기 매시 45분 발표분 전환과 기온·습도·바람의 10분 갱신을 확인한다.
  const ultra = Math.floor((now - 5 * 60000) / 600000);
  const short = Math.floor((now - 130 * 60000) / 10800000);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function reload(query: string) {
      function save(next: State) {
        if (!controller.signal.aborted) set(prev => ({ ...prev, [query]: next }));
      }
      let detail = "";
      try {
        const res = await fetch("/api/kma?" + query, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (res.status === 503 || res.status === 404 ||
            !res.headers.get("content-type")?.includes("application/json")) {
          save({ error: "기상청 예보는 서버와 인증키 설정이 필요해요." });
          return;
        }
        const { short, ultra, codes } = await res.json();
        const failure = (name: string, code?: string) =>
          code === "403" ? `기상청 API허브에서 ${name}예보조회 활용신청이 필요해요.`
            : code && `${name} 오류 ${code}`;
        detail = [failure("단기", codes?.short), failure("초단기", codes?.ultra)]
          .filter(Boolean).join(" ");
        if (!res.ok) throw Error();
        save({ runs: { short, ultra }, error: detail });
      } catch {
        if (!controller.signal.aborted)
          set(prev => ({ ...prev, [query]: { runs: prev[query]?.runs, stale: true,
            error: "기상청 예보를 갱신하지 못했어요. " + detail } }));
      }
    }
    const grids = new Set(places.map(p => grid(p.lat, p.lon)));
    grids.forEach(reload);
    return () => controller.abort();
  }, [places, enabled, ultra, short, refresh]);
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
          <small>{row.base} 발표{!state?.error && (!runs?.ultra ? " · 초단기 조회 실패" : !runs.short ? " · 단기 조회 실패" : "")}</small>
        </>
      ) : runs && "선택한 시간의 기상청 예보가 없어요."}
    </div>
  );
}
