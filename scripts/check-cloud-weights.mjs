// node --use-env-proxy scripts/check-cloud-weights.mjs [마지막 관측일 YYYY-MM-DD]
// 전운량 24시간 전 예보만 검증한다. 사진 선호도나 층별 운량의 가중치로 전용하지 않는다.
import { stations, models, observations } from "./check-asos.mjs";

const day = 86400000;
const end = process.argv[2] ?? new Date(Date.now() - 15 * 3600000).toISOString().slice(0, 10);
const date = i => new Date(Date.parse(end) - (13 - i) * day).toISOString().slice(0, 10);
const train = [], test = [];
async function read(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Error("조회 실패 " + r.status);
  return r;
}
for (const [station, [name, latitude, longitude]] of Object.entries(stations)) {
  const q = new URLSearchParams({ latitude, longitude, models: models.join(","), timezone: "Asia/Seoul",
    start_date: date(0), end_date: date(13), hourly: "cloud_cover_previous_day1" });
  const { hourly, hourly_units } = await (await read("https://previous-runs-api.open-meteo.com/v1/forecast?" + q)).json();
  const keys = models.map(m => "cloud_cover_previous_day1_" + m);
  if (!keys.every(k => hourly_units[k] === "%")) throw Error("전운량 단위 오류");
  const index = new Map(hourly.time.map((t, i) => [t, i]));
  for (let i = 1; i < 14; i += 2) {
    const html = await (await read("https://www.weather.go.kr/w/weather/land/city-obs.do?type=t99&mode=0&stn=" + station +
      "&tm=" + date(i).replaceAll("-", ".") + ".23%3A00")).text();
    for (const d of [i - 1, i]) {
      const rows = d < 10 ? train : test;
      const before = rows.length;
      for (const [time, { cloud }] of observations(html, date(d), station)) {
        const pair = keys.map(k => hourly[k][index.get(time)]);
        if (cloud !== null && pair.every(x => Number.isFinite(x) && x >= 0 && x <= 100))
          rows.push([cloud * 10, ...pair]);
      }
      if (rows.length === before) throw Error(name + " " + date(d) + " 비교 자료 없음");
    }
  }
}
const mae = (rows, w) => rows.reduce((sum, [y, g, u]) => sum + Math.abs(y - (w*g + (1-w)*u)), 0) / rows.length;
const candidates = Array.from({length: 21}, (_, i) => i / 20);
const best = candidates.sort((a,b) => mae(train,a) - mae(train,b) || Math.abs(a-.5) - Math.abs(b-.5))[0];
console.log(date(0), "부터 학습", train.length, date(10), "부터 검증", test.length);
for (const w of new Set([1,0,.5,best]))
  console.log("GFS 비중", w, "학습/검증 MAE(%p)", mae(train,w).toFixed(2), mae(test,w).toFixed(2));
