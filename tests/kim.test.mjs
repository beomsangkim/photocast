import test from "node:test";
import assert from "node:assert/strict";
import { parseKim, parseKimWind } from "../scripts/kim.mjs";

const tm = "2026121918";
const times = [Date.UTC(2026, 11, 20), Date.UTC(2026, 11, 20, 3)];
const response = `========
| TMFC | TMEF | VAR | LON | LAT | 2026122000 | 2026122003 |
========
| 2026121918 | 2026122000 | HCDC | 127.311 | 37.526 | 0.1 | 0.0 |
| 2026121918 | 2026122000 | LCDC | 127.311 | 37.526 | 0.0 | 1.0 |
| 2026121918 | 2026122000 | MCDC | 127.311 | 37.526 | -999 |   |
========`;

test("KIMG는 UTC 열과 층 이름을 맞추고 결측과 0을 구분한다", () => {
  assert.deepEqual(parseKim(response, tm, times), [
    { time: times[0], LCDC: 0, MCDC: null, HCDC: 0.1 },
    { time: times[1], LCDC: 1, MCDC: null, HCDC: 0 },
  ]);
});

test("KIMG 오류 본문, 다른 발표분, 누락 시각, 중복 층을 거부한다", () => {
  assert.throws(() => parseKim("<Error>", tm, times));
  assert.throws(() => parseKim(response, "2026122000", times));
  assert.throws(() => parseKim(response, tm, times.slice(1)));
  assert.throws(() => parseKim(response.replace("HCDC", "MCDC"), tm, times));
});

import handler, { kimWindow } from "../api/kim.js";
import { utcHour } from "../scripts/kim.mjs";

const now = Date.parse("2026-12-20T13:00+09:00");
test("KIM 조회는 KST 오늘부터 모레까지, 해당 시간대 시작 전 발표분으로 제한한다", () => {
  const am = kimWindow("2026-12-20", "am", now);
  const pm = kimWindow("2026-12-20", "pm", now);
  assert.deepEqual(am.times.map(utcHour), ["2026121918","2026121921","2026122000","2026122003"]);
  assert.deepEqual(pm.times.map(utcHour), ["2026122003","2026122006","2026122009","2026122012"]);
  assert.ok(am.issue < am.times[0]);
  assert.equal(utcHour(kimWindow("2026-12-22", "pm", now).issue), "2026121918");
  assert.equal(kimWindow("2026-12-23", "pm", now), null);
  assert.equal(kimWindow("2026-12-19", "am", now), null);
  assert.equal(kimWindow("2026-12-20", "bad", now), null);
});

test("KIM 중계는 오류 본문을 숨기고 실패 후 재조회하며 동일 요청을 공유한다", async t => {
  const saved = process.env.KMA_HUB_AUTH_KEY;
  t.after(() => {
    if (saved === undefined) delete process.env.KMA_HUB_AUTH_KEY;
    else process.env.KMA_HUB_AUTH_KEY = saved;
  });
  process.env.KMA_HUB_AUTH_KEY = "fake-key";
  t.mock.method(Date, "now", () => now);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async url => {
    calls++;
    if (calls === 1) return new Response(url, { status: 403 });
    const rows = ["LCDC","MCDC","HCDC"].map(layer =>
      `|2026121918|2026122003|${layer}|127.311|37.526|0|0.2|0.5|1|`);
    return new Response(["|TMFC|TMEF|VAR|LON|LAT|2026122003|2026122006|2026122009|2026122012|", ...rows].join("\n"));
  });
  async function get(lat) {
    const res = { setHeader() {}, end(s) { this.body = JSON.parse(s); } };
    await handler({ method: "GET", url: "/api/kim?date=2026-12-20&period=pm&lon=127.311&lat=" + lat }, res);
    return res;
  }
  assert.equal((await get(80)).statusCode, 400);
  const denied = await get(37.526);
  assert.equal(denied.statusCode, 403);
  assert.deepEqual(denied.body, {});
  const [first, second] = await Promise.all([get(37.526), get(37.526)]);
  assert.equal(first.body.samples[2].HCDC, 0.5);
  assert.deepEqual(first.body, second.body);
  assert.equal(calls, 2);
});

test("KIMG 바람의 동서·남북 성분을 향하는 방향으로 변환하고 무풍과 결측을 구분한다", () => {
  const parse = rows => parseKimWind(rows.map(r => "2026122000 2026122003 13 " + r).join("\n") + "\n#7777END", ...times);
  const { flow } = parse(["850 -3.0e+00 u(m/s)", "850 4 v(m/s)", "500 0 v(m/s)", "500 0 u(m/s)",
    "300 2 u(m/s)", "300 -999 v(m/s)"]);
  assert.equal(flow[0].speed, 5);
  assert.ok(Math.abs(flow[0].toward - 323.13) < 0.01);
  assert.deepEqual(flow[1], {speed:0, toward:null});
  assert.equal(flow[2], null);
  assert.throws(() => parse(["850 1 u(m/s)", "850 1 v(km/h)"]));
  assert.throws(() => parseKimWind("# ERROR : NetCDF: Variable not found", ...times));
  assert.throws(() => parseKimWind("2026122000 2026122006 13 850 2 u(m/s)\n#7777END", ...times));
});

test("KIM 바람은 실패한 시간만 재조회하고 정상 시각은 공유한다", async t => {
  const saved = process.env.KMA_HUB_AUTH_KEY;
  t.after(() => {
    if (saved === undefined) delete process.env.KMA_HUB_AUTH_KEY;
    else process.env.KMA_HUB_AUTH_KEY = saved;
  });
  process.env.KMA_HUB_AUTH_KEY = "fake-key";
  t.mock.method(Date, "now", () => now);
  const calls = [];
  t.mock.method(globalThis, "fetch", async url => {
    const q = new URL(url).searchParams;
    assert.equal(q.get("name"),"u,v");
    const hf = Number(q.get("hf"));
    calls.push(hf);
    if (hf === 14 && calls.length <= 3) return new Response(url, {status:403});
    const time = utcHour(Date.parse("2026-12-19T18:00Z") + hf * 3600000);
    return new Response(["u","v"].map(v => `2026121918 ${time} 13 850 1 ${v}(m/s)`).join("\n") + "\n#7777END");
  });
  async function get(h) {
    const res = {setHeader(){},end(s){this.body=JSON.parse(s)}};
    await handler({method:"GET",url:"/api/kim?date=2026-12-20&period=pm&lat=37.526&lon=127.311&windHour="+h},res);
    return res;
  }
  assert.equal((await get(99)).statusCode,400);
  const partial = await get(17);
  assert.deepEqual(partial.body.samples.map(s=>utcHour(s.time)),["2026122007","2026122009"]);
  assert.equal((await get(17)).body.samples.length,3);
  assert.deepEqual(calls,[13,14,15,14]);
});
