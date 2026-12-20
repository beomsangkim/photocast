import { test } from "node:test";
import assert from "node:assert/strict";
import handler, { getRun, issue } from "../api/kma.js";
import { domestic, grid, precipitation } from "../src/kma.ts";

test("서울과 제주 5km 격자", () => {
  assert.equal(grid(37.5665, 126.978), "nx=60&ny=127");
  assert.equal(grid(33.4996, 126.5312), "nx=53&ny=38");
});

test("한국 시간으로 발표 전후와 연도 경계를 구분한다", () => {
  const at = time => Date.parse("2026-01-01T" + time + ":00+09:00");
  assert.equal(issue(at("00:44"), true), "202512312330");
  assert.equal(issue(at("00:45"), true), "202601010030");
  assert.equal(issue(at("02:09"), false), "202512312300");
  assert.equal(issue(at("02:10"), false), "202601010200");
  assert.equal(issue(at("23:10"), false), "202601012300");
});

test("초단기를 우선하고 정시 이후 다음 구간은 단기로 전환한다", () => {
  const runs = {
    ultra: { base: "202612312230", hours: { 202612312300: { T1H: "0", PTY: "1", RN1: "1mm 미만" } } },
    short: { base: "202612312000", hours: {
      202612312300: { TMP: "1" }, 202701010000: { TMP: "-2", SKY: "1", POP: "0", PCP: "강수없음" },
    } },
  };
  const at = m => domestic(runs, "2026-12-31", m);
  assert.equal(at(1380).values, "비 · 0°C · 1mm 미만");
  assert.equal(at(1381).label, "단기");
  assert.equal(at(1381).values, "맑음 · -2°C · 강수확률 0% · 강수없음");
  assert.equal(at(1439).hour, "다음 날 00:00");
  assert.equal(at(0), undefined);
});

test("인증키를 숨기고 단기 성공 자료만 캐시하며 초단기 실패를 격리한다", async t => {
  const hubBefore = process.env.KMA_HUB_AUTH_KEY;
  delete process.env.KMA_HUB_AUTH_KEY;
  const before = process.env.KMA_SERVICE_KEY;
  t.after(() => {
    if (hubBefore !== undefined) process.env.KMA_HUB_AUTH_KEY = hubBefore;
    else delete process.env.KMA_HUB_AUTH_KEY;
    if (before === undefined) delete process.env.KMA_SERVICE_KEY;
    else process.env.KMA_SERVICE_KEY = before;
  });
  const call = async (url = "/api/kma?nx=60&ny=127") => {
    const res = { setHeader() {}, end(s) { this.body = JSON.parse(s); } };
    await handler({ method: "GET", url }, res);
    return res;
  };
  delete process.env.KMA_SERVICE_KEY;
  assert.equal((await call()).statusCode, 503);
  process.env.KMA_SERVICE_KEY = "test+/=";
  assert.equal((await call("/api/kma?nx=0&ny=127")).statusCode, 400);
  let count = 0;
  t.mock.method(globalThis, "fetch", async url => {
    const u = new URL(url);
    assert.equal(u.searchParams.get("serviceKey"), "test+/=");
    if (u.pathname.endsWith("getUltraSrtFcst")) return Response.json({response:{header:{resultCode:"03"}}});
    count++;
    const item = [["TMP","0"], ["REH","-999"], ["WSD","1.2"]].map(([category, fcstValue]) =>
      ({ fcstDate: "20261220", fcstTime: "1000", category, fcstValue }));
    return Response.json({ response: { header: { resultCode: "00" }, body: { items: { item } } } });
  });
  const { body } = await call();
  assert.equal(body.ultra, null);
  assert.equal(body.codes.ultra, "03");
  assert.deepEqual(body.short.hours["202612201000"], { TMP:"0", WSD:"1.2" });
  assert.ok(!JSON.stringify(body).includes("test+/="));
  await call();
  assert.equal(count, 1);
  t.mock.method(globalThis, "fetch", async () => Response.json({
    OpenAPI_ServiceResponse: { cmmMsgHeader: { returnReasonCode: "10", returnAuthMsg: "test+/=" } },
  }, { status: 400 }));
  const failure = await call("/api/kma?nx=61&ny=127");
  assert.equal(failure.statusCode, 502);
  assert.deepEqual(failure.body, { error: "unavailable", codes: { short: "10", ultra: "10" } });
});

test("API허브는 별도 키와 전용 경로만 사용하고 공공데이터포털 캐시와 구분한다", async t => {
  const original = process.env.KMA_HUB_AUTH_KEY;
  t.after(() => {
    if (original === undefined) delete process.env.KMA_HUB_AUTH_KEY;
    else process.env.KMA_HUB_AUTH_KEY = original;
  });
  process.env.KMA_HUB_AUTH_KEY = "hub-test";
  const calls = [];
  t.mock.method(globalThis, "fetch", async url => {
    const u = new URL(url);
    calls.push(u.pathname.split("/").pop());
    assert.equal(u.origin, "https://apihub.kma.go.kr");
    assert.ok(u.pathname.startsWith("/api/typ02/openApi/VilageFcstInfoService_2.0/"));
    assert.equal(u.searchParams.get("authKey"), "hub-test");
    assert.ok(!u.searchParams.has("serviceKey"));
    return Response.json({ result: { status: 401 } }, { status: 401 });
  });
  const res = { setHeader() {}, end(s) { this.body = JSON.parse(s); } };
  await handler({ method: "GET", url: "/api/kma?nx=60&ny=127" }, res);
  assert.deepEqual(calls.sort(), ["getUltraSrtFcst", "getVilageFcst"]);
  assert.deepEqual(res.body.codes, { short: "401", ultra: "401" });
});

test("강수 구간 하한과 강수 형태를 쓰고 강수확률은 강수량으로 해석하지 않는다", () => {
  const run = row => ({base:"202612201400",hours:{202612201800:row}});
  const read = (row, short = null) => precipitation({ ultra:run(row), short }, "2026-12-20", 17*60+1);
  assert.equal(read({RN1:"1mm 미만"}).lower, 0);
  assert.equal(read({RN1:"1mm 미만"}).wet, true);
  assert.equal(read({RN1:"30.0~50.0mm"}).lower, 30);
  assert.equal(read({RN1:"50mm 이상"}).lower, 50);
  assert.equal(read({PTY:"3"}).text, "눈");
  assert.equal(read({POP:"90"}), undefined);
  assert.equal(read({RN1:"-999"}), undefined);
  assert.equal(read({RN1:"강수없음"},run({PCP:"5"})).wet, false);
  assert.equal(read({T1H:"3"},run({PCP:"5"})).label, "단기");
});

test("기상청 강수 판정은 정시 직후부터 다음 누적 시간을 쓴다", () => {
  const runs = {ultra:null,short:{base:"202612312000",hours:{
    202612312300:{PCP:"강수없음"},202701010000:{PCP:"1mm"},
  }}};
  assert.equal(precipitation(runs,"2026-12-31",1380).wet,false);
  assert.equal(precipitation(runs,"2026-12-31",1381).lower,1);
});

function okRun() {
  const item = [{ fcstDate: "20261220", fcstTime: "1000", category: "PTY", fcstValue: "0" }];
  return Response.json({ response: { header: { resultCode: "00" }, body: { items: { item } } } });
}

test("동일 격자 요청을 공유하고 HTTP 오류 코드와 예외를 캐시하지 않는다", async t => {
  const now = Date.parse("2026-12-20T09:00+09:00");
  const get = () => getRun(true, "test", 74, 78, false, now);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (calls === 1) return Response.json({ result: { status: 403 } });
    if (calls === 2) throw Error("offline");
    return okRun();
  });
  assert.deepEqual(await Promise.all([get(), get()]), [{code:"403"}, {code:"403"}]);
  await assert.rejects(get(), /offline/);
  const [a, b] = await Promise.all([get(), get()]);
  assert.equal(a, b);
  assert.equal(await get(), a);
  assert.equal(calls, 3);
});

test("오래된 초단기 요청 실패가 새 버킷을 지우지 않는다", async t => {
  const now = Date.parse("2026-12-20T09:04+09:00");
  const get = offset => getRun(true, "test", 75, 78, true, now + offset);
  const pending = Promise.withResolvers();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => ++calls === 1 ? pending.promise : okRun());
  const first = get(0);
  const current = await get(60000);
  pending.reject(Error("late"));
  await assert.rejects(first, /late/);
  assert.equal(await get(60000), current);
  assert.equal(calls, 2);
});

test("초단기 10분 갱신이 같은 격자 수만큼만 캐시를 점유한다", async t => {
  const now = Date.parse("2026-12-20T08:15+09:00");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return okRun(); });
  const get = (x, ultra, i) => getRun(true,"test",x,100,ultra,now+i*600000);
  const short = await get(1,false,0);
  for (let i=0; i<14; i++) for (let x=1; x<=10; x++) await get(x,true,i);
  assert.equal(await get(1,false,13), short);
  assert.equal(calls, 141);
  assert.notEqual(await get(1,false,18), short);
});

test("먼 날짜의 단기 전용 요청은 초단기 API를 호출하지 않는다", async t => {
  const saved = process.env.KMA_HUB_AUTH_KEY;
  process.env.KMA_HUB_AUTH_KEY = "test";
  t.after(() => {
    if (saved === undefined) delete process.env.KMA_HUB_AUTH_KEY;
    else process.env.KMA_HUB_AUTH_KEY = saved;
  });
  const calls = [];
  t.mock.method(globalThis, "fetch", async url => {
    calls.push(new URL(url).pathname.split("/").pop());
    return okRun();
  });
  const res = { setHeader() {}, end(s) { this.body = JSON.parse(s); } };
  await handler({ method: "GET", url: "/api/kma?nx=65&ny=80&shortOnly=1" }, res);
  assert.deepEqual(calls, ["getVilageFcst"]);
  assert.equal(res.body.ultra, null);
});
