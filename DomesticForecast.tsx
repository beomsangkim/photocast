import { useEffect, useState } from "react";
import { domestic, grid, type Runs } from "./kma";
import type { Place } from "./forecast";

type Props = { place: Place; date: string; time: number; now: number; refresh: number };

export function DomesticForecast({ place, date, time, now, refresh }: Props) {
  const query = grid(place.lat, place.lon);
  const [result, set] = useState<{ query: string; runs?: Runs; error?: string }>();
  // 초단기 매시 45분 발표분 전환과 기온·습도·바람의 10분 갱신을 확인한다.
  const ultra = Math.floor((now - 5 * 60000) / 600000);
  const short = Math.floor((now - 130 * 60000) / 10800000);
  useEffect(() => {
    const controller = new AbortController();
    async function reload() {
      let detail = "";
      try {
        const res = await fetch("/api/kma?" + query, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (res.status === 503 || res.status === 404 ||
            !res.headers.get("content-type")?.includes("application/json")) {
          set({ query, error: "기상청 예보는 서버와 인증키 설정이 필요해요." });
          return;
        }
        const { short, ultra, codes } = await res.json();
        const failure = (name: string, code?: string) =>
          code === "403" ? `기상청 API허브에서 ${name}예보조회 활용신청이 필요해요.`
            : code && `${name} 오류 ${code}`;
        detail = [failure("단기", codes?.short), failure("초단기", codes?.ultra)]
          .filter(Boolean).join(" ");
        if (!res.ok) throw Error();
        if (!controller.signal.aborted) set({ query, runs: { short, ultra }, error: detail });
      } catch {
        if (!controller.signal.aborted)
          set(prev => ({ query, runs: prev?.query === query ? prev.runs : undefined,
            error: "기상청 예보를 갱신하지 못했어요. " + detail }));
      }
    }
    reload();
    return () => controller.abort();
  }, [query, ultra, short, refresh]);

  const state = result?.query === query ? result : undefined;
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
