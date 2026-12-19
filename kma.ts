// 기상청 동네예보 5 km Lambert 정각원추 격자
export function grid(lat: number, lon: number) {
  const rad = Math.PI / 180;
  const tan = (deg: number) => Math.tan(Math.PI / 4 + deg * rad / 2);
  const n = Math.log(Math.cos(30 * rad) / Math.cos(60 * rad)) / Math.log(tan(60) / tan(30));
  const radius = (deg: number) =>
    6371.00877 / 5 * Math.cos(30 * rad) / n * (tan(30) / tan(deg)) ** n;
  const theta = (lon - 126) * rad * n;
  const nx = Math.round(43 + radius(lat) * Math.sin(theta));
  const ny = Math.round(136 + radius(38) - radius(lat) * Math.cos(theta));
  return `nx=${nx}&ny=${ny}`;
}

type Hour = Partial<Record<"TMP" | "T1H" | "SKY" | "PTY" | "POP" | "PCP" | "RN1" | "WSD" | "REH", string>>;
type Run = { base: string; hours: Record<string, Hour> };
export type Runs = { short: Run | null; ultra: Run | null };

const sky: Record<string, string> = { 1: "맑음", 3: "구름 많음", 4: "흐림" };
const rain: Record<string, string> = {
  1: "비", 2: "비 또는 눈", 3: "눈", 4: "소나기", 5: "빗방울",
  6: "빗방울 또는 눈날림", 7: "눈날림",
};

export function domestic(runs: Runs, date: string, minutes: number) {
  // 직전 1시간 강수량 구간의 끝 정시. 23시 이후는 다음 날 00시.
  const end = Date.parse(date + "T00:00Z") + Math.ceil(minutes / 60) * 3600000;
  const time = new Date(end).toISOString().slice(0, 16).replace(/\D/g, "");
  const ultra = runs.ultra?.hours[time];
  const row = ultra ?? runs.short?.hours[time];
  if (!row) return;
  const base = (ultra ? runs.ultra : runs.short)!.base;
  const amount = row.RN1 ?? row.PCP;
  return {
    label: ultra ? "초단기" : "단기",
    base: base.slice(4, 6) + "/" + base.slice(6, 8) + " " + base.slice(8, 10) + ":" + base.slice(10),
    hour: (minutes > 1380 ? "다음 날 " : "") + time.slice(8, 10) + ":00",
    values: [
      rain[row.PTY ?? ""] ?? sky[row.SKY ?? ""],
      (row.T1H ?? row.TMP) && (row.T1H ?? row.TMP) + "°C",
      row.POP && "강수확률 " + row.POP + "%",
      amount && (/^\d+(\.\d+)?$/.test(amount) ? "강수 " + amount + " mm" : amount),
      row.WSD && "바람 " + row.WSD + " m/s",
      row.REH && "습도 " + row.REH + "%",
    ].filter(Boolean).join(" · "),
  };
}
