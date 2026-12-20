// node --use-env-proxy scripts/compare-models.mjs 2026-12-19
import { stations, observations, models } from "./check-asos.mjs";
import { utcHour } from "./kim.mjs";
import { setTimeout as delay } from "node:timers/promises";

const day = 86400000;
const names = ["KIM", "GFS", "UKMO"];
export function totalCloud(text, time) {
  if (text.includes("# ERROR") || !text.includes("#7777END")) throw Error("KIM 자료 없음");
  const rows = text.split(/\r?\n/).filter(line => /^\s*\d/.test(line));
  if (rows.length !== 1) throw Error("KIM 행 오류");
  const [base, valid, , level, raw, name] = rows[0].trim().split(/\s+/);
  const n = Number(raw);
  if (base !== utcHour(time - day) || valid !== utcHour(time) || level !== "0" ||
      name !== "tcld(1)" || !(n >= 0 && n <= 1)) throw Error("KIM 시각·단위·값 오류");
  return n * 100;
}

async function read(url) {
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(url, { redirect:"error", signal: AbortSignal.timeout(20000) });
      if (res.ok) return await res.text();
      if (res.status < 500) throw Error("HTTP " + res.status);
    } catch (e) {
      if (/^HTTP \d+$/.test(e.message)) throw e;
    }
    await delay(500);
  }
  throw Error("기상자료 연결 실패");
}

async function collect(end, key) {
  const date = i => new Date(Date.parse(end) - (13 - i) * day).toISOString().slice(0,10);
  const rows = [];
  for (const [station, [name, lat, lon]] of Object.entries(stations)) {
    const q = new URLSearchParams({ latitude:lat, longitude:lon, models:models.join(","), timezone:"Asia/Seoul",
      start_date:date(0), end_date:end, hourly:"cloud_cover_previous_day1" });
    const { hourly, hourly_units } = JSON.parse(await read("https://previous-runs-api.open-meteo.com/v1/forecast?" + q));
    const indices = new Map(hourly.time.map((time, i) => [time, i]));
    const keys = models.map(m => "cloud_cover_previous_day1_" + m);
    if (!keys.every(k => hourly_units[k] === "%")) throw Error("전운량 단위 오류");
    for (let i = 1; i < 14; i += 2) {
      const html = await read("https://www.weather.go.kr/w/weather/land/city-obs.do?type=t99&mode=0&stn=" + station +
        "&tm=" + date(i).replaceAll("-", ".") + ".23%3A00");
      for (const d of [i - 1,i]) {
        const obs = observations(html, date(d), station);
        for (const hour of ["03","09","15","21"]) {
          const stamp = date(d) + "T" + hour + ":00";
          const cloud = obs.get(stamp)?.cloud;
          const index = indices.get(stamp);
          if (index === undefined) continue;
          const pair = keys.map(k => hourly[k][index]);
          if (cloud == null || !pair.every(n => Number.isFinite(n) && n >= 0 && n <= 100)) continue;
          rows.push({name, lat, lon, stamp, observed:cloud * 10, pair, train:d < 10});
        }
      }
    }
  }
  // KIM 전구모델 00·06·12·18 UTC 발표분의 +24시간만 사용한다.
  let next = 0;
  async function worker() {
    while (next < rows.length) {
      const row = rows[next++];
      const time = Date.parse(row.stamp + "+09:00");
      const q = new URLSearchParams({ group:"KIMG", nwp:"NE57", data:"U", name:"tcld", tmfc:utcHour(time-day),
        hf:"24", disp:"A", help:"1", lat:row.lat, lon:row.lon, authKey:key });
      try {
        row.kim = totalCloud(await read("https://apihub.kma.go.kr/api/typ06/cgi-bin/url/nph-kim_nc_pt_txt2_std?" + q), time);
      } catch (e) {
        if (/^HTTP (401|403|429)$/.test(e.message)) { next = rows.length; throw e; }
        console.error(row.name, row.stamp, "KIM 제외");
      }
    }
  }
  await Promise.all([worker(), worker()]);
  return rows.filter(r => r.kim != null);
}

export function scores(rows, weights) {
  if (!rows.length) throw Error("공통 표본 없음");
  const errors = rows.map(r => [r.kim, ...r.pair].reduce((s, x, i) => s + weights[i] * x, 0) - r.observed);
  const avg = fn => errors.reduce((s,e) => s + fn(e), 0) / errors.length;
  return { mae: avg(Math.abs), bias: avg(e=>e), rmse: Math.sqrt(avg(e=>e*e)) };
}

export function fit(rows) {
  let best = [1/3,1/3,1/3];
  let min = scores(rows,best).mae;
  for (let i=0; i<=20; i++) for (let j=0; j<=20-i; j++) {
    const weights = [i/20,j/20,(20-i-j)/20];
    const {mae} = scores(rows,weights);
    if (mae < min - 1e-9) { best=weights; min=mae; }
  }
  return best;
}

if (import.meta.main) {
  const key = process.env.KMA_HUB_AUTH_KEY?.trim();
  if (!key) throw Error("KMA_HUB_AUTH_KEY 필요");
  const end = process.argv[2] ?? new Date(Date.now() - 15*3600000).toISOString().slice(0,10);
  if (!/^\d{4}-\d\d-\d\d$/.test(end) || new Date(end).toISOString().slice(0,10) !== end) throw Error("날짜 오류");
  const rows = await collect(end,key);
  const train = rows.filter(r=>r.train), test = rows.filter(r=>!r.train);
  const fitted = fit(train);
  console.log("가중치 KIM/GFS/UKMO", fitted, "· 공통 표본", rows.length, "/ 112");
  const groups = { "앞 10일":train, "검증 4일":test, "전체":rows };
  for (const [name] of Object.values(stations)) groups[name] = test.filter(r => r.name === name);
  for (const [label, group] of Object.entries(groups)) {
    console.log(label, group.length, "건 · MAE / 편향 / RMSE (%p)");
    if (!group.length) continue;
    for (const [i,w] of [[1,0,0],[0,1,0],[0,0,1],[0,.5,.5],[1/3,1/3,1/3],fitted].entries())
      console.log(names[i] ?? ["두 모델","세 모델","학습"][i-3], ...Object.values(scores(group,w)).map(n=>n.toFixed(2)));
  }
}
