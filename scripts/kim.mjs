export const layers = ["LCDC", "MCDC", "HCDC"];
export const utcHour = ms => new Date(ms).toISOString().replace(/\D/g, "").slice(0, 10);

export function parseKim(text, tm, times) {
  const [header, ...rows] = text.split(/\r?\n/)
    .filter(line => line.trim().startsWith("|"))
    .map(line => line.trim().slice(1, -1).split("|").map(s => s.trim()));
  if (header?.join() !== ["TMFC", "TMEF", "VAR", "LON", "LAT", ...times.map(utcHour)].join())
    throw Error("예보 시각 또는 응답 형식 오류");

  const result = times.map(time => ({ time }));
  for (const layer of layers) {
    const matches = rows.filter(row => row[2] === layer);
    if (matches.length !== 1 || matches[0][0] !== tm || matches[0].length !== header.length)
      throw Error(layer + " 발표 시각 또는 자료 행 오류");
    result.forEach((sample, i) => {
      const raw = matches[0][5 + i];
      const value = Number(raw);
      sample[layer] = raw && value >= 0 && value <= 1 ? value : null;
    });
  }
  return result;
}

export async function fetchKim(point, tm, times, key) {
  const query = new URLSearchParams({
    nwp: "KIMG", varn: layers.join(":"), tm, int: "3", ...point, authKey: key,
    tmef1: utcHour(times[0]) + "00", tmef2: utcHour(times.at(-1)) + "00",
  });
  const res = await fetch("https://apihub.kma.go.kr/api/typ01/cgi-bin/url/nph_sun_nwp_txt?" + query,
    { redirect: "error", signal: AbortSignal.timeout(55000) });
  if (!res.ok) throw Object.assign(Error("KIM 조회 실패"), { status: res.status });
  return parseKim(await res.text(), tm, times);
}

// KIMG 등압면 u는 동쪽, v는 북쪽 성분(m/s). 북쪽에서 시계방향으로 향하는 각도.
export function parseKimWind(text, issue, time) {
  if (text.includes("# ERROR") || !text.includes("#7777END")) throw Error("KIM 바람 응답 오류");
  const levels = [850, 500, 300];
  const components = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!/^\s*\d/.test(line)) continue;
    const [base, valid, , level, raw, name] = line.trim().split(/\s+/);
    if (base !== utcHour(issue) || valid !== utcHour(time)) throw Error("KIM 바람 시각 오류");
    if (!levels.includes(Number(level)) || !/^[uv]\(m\/s\)$/.test(name)) continue;
    const id = level + name[0];
    if (components.has(id)) throw Error("KIM 바람 중복");
    const n = Number(raw);
    // 결측 코드 등 비현실적인 성분은 방향 계산에서 제외한다.
    if (Number.isFinite(n) && Math.abs(n) < 300) components.set(id, n);
  }
  const flow = levels.map(level => {
    const u = components.get(level + "u"), v = components.get(level + "v");
    if (u == null || v == null) return null;
    const speed = Math.hypot(u, v);
    return { speed, toward: speed === 0 ? null : (Math.atan2(u, v) * 180 / Math.PI + 360) % 360 };
  });
  if (!flow.some(Boolean)) throw Error("KIM 바람 자료 없음");
  return { time, flow };
}

export async function fetchKimWind(point, issue, time, key) {
  const query = new URLSearchParams({
    group: "KIMG", nwp: "NE57", data: "P", name: "u,v", tmfc: utcHour(issue),
    hf: String((time - issue) / 3600000), disp: "A", help: "1", ...point, authKey: key,
  });
  const res = await fetch("https://apihub.kma.go.kr/api/typ06/cgi-bin/url/nph-kim_nc_pt_txt2_std?" + query,
    { redirect: "error", signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw Object.assign(Error("KIM 바람 조회 실패"), { status: res.status });
  return parseKimWind(await res.text(), issue, time);
}
