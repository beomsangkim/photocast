// Node 24: node --use-env-proxy scripts/check-asos.mjs [YYYY-MM-DD] [108|112]
import { getRun } from "../api/kma.js";
import { grid } from "../src/kma.ts";

export const stations = {
  108: ["서울", 37.57142, 126.9658],
  112: ["인천", 37.47772, 126.6249],
};

export function observations(html, date, station) {
  const rows = new Map();
  if (!html.includes("운량<br/>1/10") || !html.includes("현재<br/>기온")) throw Error("관측 표 형식 변경");
  for (const [row] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)) {
    const match = row.match(/city-obs\.do\?tm=(\d{4}\.\d{1,2}\.\d{1,2})\.(\d{1,2}):00[^"]*?;stn=(\d+)"/);
    if (!match || match[1].split(".").map(v => v.padStart(2, "0")).join("-") !== date || match[3] !== station) continue;
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1].trim());
    const cloud = /^(?:[0-9]|10)$/.test(cells[3]) ? Number(cells[3]) : null;
    const temp = /^-?\d+(\.\d+)?$/.test(cells[5]) ? Number(cells[5]) : null;
    rows.set(date + "T" + match[2].padStart(2, "0") + ":00", { cloud, temp });
  }
  if (!rows.size) throw Error("해당 날짜·지점의 관측 자료 없음");
  return rows;
}

// 기상청 하늘상태 기준에 맞춰 전운량을 10분율로 반올림한다.
export function sky(percent) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  const tenths = Math.round(percent / 10);
  return tenths <= 5 ? "1" : tenths <= 8 ? "3" : "4";
}

export const models = ["gfs_global", "ukmo_global_deterministic_10km"];
export function compare(obs, hourly, hours) {
  const cloud = [], temp = [];
  hourly.time.forEach((time, i) => {
    const actual = obs.get(time);
    if (!actual) return;
    const kma = hours[time.replace(/\D/g, "")];
    const values = field => models.map(model => hourly[field + "_previous_day1_" + model]?.[i]);
    const skies = values("cloud_cover").map(sky);
    if (actual.cloud !== null && ["1","3","4"].includes(kma?.SKY) && skies.every(Boolean))
      cloud.push([time.slice(11), sky(actual.cloud * 10), kma.SKY, ...skies]);
    const temps = [actual.temp, kma?.TMP ? Number(kma.TMP) : null, ...values("temperature_2m")];
    if (temps.every(Number.isFinite)) temp.push(temps);
  });
  return { cloud, temp };
}

async function check() {
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const [date = new Date(Date.now() - 15 * 3600000).toISOString().slice(0, 10), station = "108"] = process.argv.slice(2);
  if (!Object.hasOwn(stations, station) || !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date || date >= today)
    throw Error("지난 날짜(YYYY-MM-DD)와 지점(108 또는 112)을 입력하세요.");
  const [name, latitude, longitude] = stations[station];
  const key = process.env.KMA_HUB_AUTH_KEY?.trim();
  if (!key) throw Error("KMA_HUB_AUTH_KEY 설정 필요");
  const point = new URLSearchParams(grid(latitude, longitude));
  const query = new URLSearchParams({ latitude, longitude, models: models.join(","), timezone: "Asia/Seoul",
    start_date: date, end_date: date, hourly: "temperature_2m_previous_day1,cloud_cover_previous_day1" });
  const [city, previous, run] = await Promise.all([
    fetch("https://www.weather.go.kr/w/weather/land/city-obs.do?type=t99&mode=0&stn=" + station + "&tm=" + date.replaceAll("-", ".") + ".23%3A00", { signal: AbortSignal.timeout(20000) }),
    fetch("https://previous-runs-api.open-meteo.com/v1/forecast?" + query, { signal: AbortSignal.timeout(20000) }),
    getRun(true, key, point.get("nx"), point.get("ny"), false, Date.parse(date + "T00:00:00+09:00") - 1800000)
      .catch(() => null),
  ]);
  if (!run?.hours) throw Error("기상청 전날 23시 예보 조회 실패");
  if (!city.ok || !previous.ok) throw Error("관측 또는 이전 예보 조회 실패");
  const obs = observations(await city.text(), date, station);
  const { hourly } = await previous.json();
  const { cloud, temp } = compare(obs, hourly, run.hours);
  console.log(name, station, date, "KST · 기상청", run.base, "발표 · GFS/UKMO 24시간 전");
  console.log("시각 관측 기상청 GFS UKMO (1 맑음, 3 구름많음, 4 흐림)");
  for (const row of cloud) console.log(...row);
  console.log("공통 표본 · 하늘상태", cloud.length, "기온", temp.length);
  const split = cloud.filter(([, , , gfs, ukmo]) => gfs !== ukmo);
  console.log("GFS·UKMO 불일치", split.length, "그중 둘 다 빗나감",
    split.filter(([, actual, , gfs, ukmo]) => actual !== gfs && actual !== ukmo).length);
  for (const [i, model] of ["기상청", "GFS", "UKMO"].entries()) {
    const hits = cloud.filter(row => row[1] === row[i+2]).length;
    const mae = temp.reduce((sum, row) => sum + Math.abs(row[0] - row[i+1]), 0) / temp.length;
    console.log(model, "하늘상태 일치", hits, "기온 평균절대오차", temp.length ? mae.toFixed(2) + "°C" : "자료 없음");
  }
  if (!cloud.length || !temp.length) throw Error("공통 비교 자료 부족");
}

if (import.meta.main) check().catch(error => {
  console.error(error.constructor === Error ? error.message : error.name);
  process.exitCode = 1;
});
