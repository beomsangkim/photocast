import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const vite = await createServer({ cacheDir: "node_modules/.vite-rating-test", server: { middlewareMode: true, hmr: false } });
after(() => vite.close());
const { assess, evaluateWindow, cloudScene, skyClarity, distantView } = await vite.ssrLoadModule("/src/rating.ts");
const { defaults, load, plan, sky, weather, airFlow, cloudTrend, glowCover, glowWindow, sunPath, solarRay, loadSunPath } = await vite.ssrLoadModule("/src/forecast.ts");

const clear = { low: 0, mid: 0, high: 0, rain: 0, wind: 2, visibilityKm: 30, aod: 0.1 };
const score = (values) => assess({ ...clear, ...values }).rating;

test("맑은 날과 단일 예보 상한", () => {
  assert.equal(score({}), 4);
  assert.equal(score({ mid: 35 }), 4);
  assert.ok(Math.abs(score({ low: 25 }) - score({ low: 26 })) <= 1);
});

test("약한 강수와 촬영을 제약하는 강수를 구분한다", () => {
  assert.equal(score({ rain: 0.1 }), 4);
  assert.ok(score({ rain: 1, high: 30 }) <= 2);
  assert.equal(score({ rain: 3 }), 1);
});

test("시정과 탁도 중 더 큰 감점만 적용하고 결측으로 별점이 오르지 않는다", () => {
  for (const low of [0, 18, 35, 75]) {
    for (const visibilityKm of [1, 5, 11, 15, 30]) {
      for (const aod of [0, 0.35, 0.7]) {
        const both = score({ low, visibilityKm, aod });
        assert.equal(both, Math.min(score({ low, visibilityKm }), score({ low, aod })));
        assert.ok(score({ low, visibilityKm, aod: null }) <= both);
      }
    }
  }
  assert.ok(score({ low: 20, aod: 0.7 }) < score({ low: 20 }));
  assert.ok(score({ visibilityKm: 2 }) <= 2);
  assert.match(assess({ ...clear, visibilityKm: 1 }).factor, /시정/);
});

test("필수값 누락 및 비정상 수치에서 판단을 보류한다", () => {
  for (const key of ["low", "mid", "high", "rain", "visibilityKm"]) {
    for (const value of [null, -1, NaN, Infinity]) assert.equal(score({ [key]: value }), 0);
  }
  assert.equal(score({ low: 101 }), 0);
  assert.equal(evaluateWindow([{ m: 0, w: clear }, { m: 10 }], 0).rating, 0);
});

test("중앙 등급과 가장 긴 연속 구간에 맞춰 설명을 선택한다", () => {
  const slots = [0, 0, 0, 2, 0, 2, 2].map((rain, i) => ({ m: i * 10, w: { ...clear, rain } }));
  const r = evaluateWindow(slots, 30);
  assert.deepEqual([r.rating, r.from, r.to, r.m], [4, 0, 20, 20]);
  assert.doesNotMatch(r.note, /강수/);
});

const place = defaults[0], date = "2026-12-20";
const rows = Array.from({ length: 24 }, () => ({ ...clear }));
const pair = w => ({ gfs: w, ukmo: w });
const data = { [place.name]: { [date]: rows.map(pair) } };

test("정시 직후에만 다음 강수 구간을 적용하고 순간값만 보간한다", () => {
  const hours = rows.slice();
  hours[18] = { ...clear, rain: 2, visibilityKm: 10, aod: null };
  const at = m => weather(place, date, 17 * 60 + m, { [place.name]: { [date]: hours.map(pair) } });
  assert.deepEqual([at(0).rain, at(1).rain, at(60).rain, at(61).rain], [0, 2, 2, 0]);
  assert.equal(at(30).visibilityKm, 20);
  assert.equal(at(30).aod, null);
});

test("이미 지난 구간은 앞으로의 추천에서 뺀다", () => {
  const { start, set } = sky(place, date);
  const at = m => plan(place, date, true, data, start + (set + m) * 60000);
  assert.equal(at(1).from, set + 10);
  assert.equal(at(29).from, at(29).to);
  assert.equal(at(31).past, true);
});

const dual = (w, ukmo) => evaluateWindow([{ m: 30, w, ukmo }], 30, true);

test("같은 시각에 두 예보가 모두 좋을 때만 5점을 허용한다", () => {
  assert.equal(dual(clear, clear).rating, 5);
  const poor = { ...clear, low: 95 };
  for (const r of [dual(clear, poor), dual(poor, clear)]) {
    assert.equal(r.rating, 3);
    assert.equal(r.agreement, "예보 엇갈림");
    assert.match(r.disagreement.conflict, /낮은 구름/);
    assert.deepEqual(r.models.map(m => m.rating).sort(), [1, 5]);
  }
});

test("어느 한 모델의 누락도 더 좋은 별점이나 일치로 처리하지 않는다", () => {
  for (const missing of [undefined, { ...clear, visibilityKm: null }]) {
    for (const r of [dual(missing, clear), dual(clear, missing)]) {
      assert.equal(r.rating, 0);
      assert.equal(r.agreement, "비교 자료 부족");
      assert.match(r.note, /하나뿐/);
    }
  }
  assert.ok(dual(clear, { ...clear, aod: null }).rating < 5);
});

test("대표 시각 밖의 강수 이견도 알리고 전체 창에서 5점을 제한한다", () => {
  const slots = [0, 10, 20].map(m => ({ m, w: clear, ukmo: { ...clear, rain: m ? 0 : 0.1 } }));
  const r = evaluateWindow(slots, 10, true);
  assert.equal(r.rating, 4);
  assert.equal(r.disagreement.m, 0);
  assert.match(r.disagreement.conflict, /강수/);
  assert.equal(dual(clear, { ...clear, high: 65 }).agreement, "예보 엇갈림");
});

test("모델마다 좋은 시간이 다르면 매 시각의 통합 점수로 중앙 등급을 구한다", () => {
  const bad = { ...clear, low: 99 };
  const r = evaluateWindow([
    { m: 0, w: clear, ukmo: bad },
    { m: 10, w: clear, ukmo: clear },
    { m: 20, w: bad, ukmo: clear },
  ], 10, true);
  assert.equal(r.rating, 3);
});

test("반올림 전 평가를 합치고 낮은 구름이 많은 쪽으로 고정하지 않는다", () => {
  const r = dual(clear, { ...clear, low: 49 });
  assert.deepEqual(r.models.map(m => m.rating), [5, 3]);
  assert.equal(r.rating, 4);
  assert.match(r.note, /낮은 구름/);
  // 5와 1.96의 평균은 3.48. 정수 5와 2를 평균하면 4로 과대평가한다.
  assert.equal(dual(clear, { ...clear, low: 76 }).rating, 3);
  assert.equal(dual(clear, { ...clear, low: 16 }).rating, 4);
});

test("강수와 저시정은 한 모델만 예보해도 해당 시각에 상한과 사유를 표시한다", () => {
  for (const [values, label] of [[{ rain: 1 }, /강수/], [{ visibilityKm: 2 }, /시정/]]) {
    const risk = { ...clear, ...values };
    for (const r of [dual(clear, risk), dual(risk, clear)]) {
      assert.equal(r.rating, 2);
      assert.match(r.factor, label);
      assert.match(r.disagreement.conflict, label);
    }
  }
  assert.equal(dual({ ...clear, rain: 0.1 }, { ...clear, rain: 1 }).agreement, "예보 엇갈림");
  assert.equal(dual(clear, { ...clear, rain: 0.1 }).rating, 4);
});

test("구간 내 강수 위험을 작은 이견보다 먼저 알리고 다른 시각에 2점 상한을 옮기지 않는다", () => {
  const r = evaluateWindow([0.1, 0, 1].map((rain, i) =>
    ({ m: i * 10, w: clear, ukmo: { ...clear, rain } })), 0, true);
  assert.equal(r.disagreement.m, 20);
  assert.deepEqual([r.rating, r.from, r.to], [4, 0, 10]);
});

test("별점 차이가 작아도 시야 손실이 한 등급이면 차이를 알린다", () => {
  const r = dual(clear, { ...clear, visibilityKm: 14 });
  assert.match(r.disagreement.conflict, /시정/);
  assert.match(r.note, /시야/);
  assert.equal(dual(clear, { ...clear, visibilityKm: 40 }).agreement, "예보 비슷함");
});

test("중·상층이 겹치는 정도와 낮은 구름이 가리는 면적으로 범위를 제한한다", () => {
  for (const [low, mid, high, min, max] of [
    [0,0,0,0,0], [0,40,60,60,100], [20,40,60,40,80], [100,50,80,0,0], [0,0,80,80,80],
  ]) {
    const scene = cloudScene({low, mid, high});
    assert.deepEqual([scene.min, scene.max], [min, max]);
  }
});

test("중·상층 운량만으로 구름 두께나 발색을 단정하지 않는다", () => {
  const upper = { ...clear, high: 90 };
  assert.equal(dual(upper, upper).rating, dual(clear, clear).rating);
  const covered = { ...upper, mid: 10 };
  assert.equal(dual(covered, covered).rating, 4);
  assert.match(dual(upper, { ...clear, mid: 90 }).disagreement.conflict, /중층/);
  assert.equal(dual(clear, { ...clear, high: null }).rating, 0);
});

test("태양 방위각에 따라 거리와 지구 곡률을 반영한다", () => {
  const origin = { lat: 0, lon: 0 };
  const east = sunPath(origin, 90);
  assert.deepEqual(east.map(p => p.km), [40,50,100,200,300]);
  assert.ok(Math.abs(east[2].lon - 0.89932) < 0.00001);
  assert.ok(Math.abs(east[2].lat) < 1e-8);
  assert.equal(solarRay(0, 0).at(east[4].km).height.toFixed(1), "7.1");
  assert.ok(sunPath(place, 270)[0].lon < place.lon);
});

test("원거리 예보는 지점 번호와 한국 시각을 맞추고 잘못된 단위·결측을 보존한다", async t => {
  const key = "cloud_cover_low_gfs_global";
  const row = { hourly_units: { [key]: "%" }, hourly: {
    time: [date+"T17:00",date+"T18:00"], [key]: [0,80],
  }};
  t.mock.method(globalThis, "fetch", async url => {
    const q = new URL(url).searchParams;
    assert.equal(q.get("latitude").split(",").length, 5);
    assert.equal(q.get("cell_selection"), "nearest");
    return Response.json([{...row, location_id: 3, hourly_units:{[key]:"mm"}},row,
      {...row, location_id: 4, hourly: {...row.hourly, [key]:[100,null]}}]);
  });
  const load = at => loadSunPath(place, date, at, 240, new AbortController().signal);
  const result = await load(17*60+15);
  assert.deepEqual(result.map(r => r.gfs[0]), [20,null,null,null,null]);
  assert.deepEqual(result[0].ukmo, [null,null,null]);
  assert.equal((await load(17*60))[4].gfs[0],100);
  await assert.rejects(load(12*60), /원거리 자료 없음/);
});

test("지구 그림자에 가려진 광선은 먼 거리에서도 다시 나타나지 않는다", () => {
  const shadow = solarRay(-2, 0);
  assert.ok(Math.abs(shadow.minKm - 3.883) < 0.01);
  assert.equal(shadow.at(300), null);
  const ray = solarRay(-2, 5);
  assert.equal(ray.at(0).layer, 1);
  assert.equal(ray.at(200).layer, 0);
  assert.ok(ray.at(300).height > ray.at(200).height);
  assert.equal(solarRay(-4, 10).at(40), null);
});

test("태양이 높아지면 먼 곳에서 더 높은 층을 통과한다", () => {
  const ray = solarRay(2, 0);
  assert.equal(ray.minKm, 0);
  assert.deepEqual([40,100,200].map(d => ray.at(d).layer), [0,1,2]);
  assert.equal(solarRay(0, 3).at(0).layer, 1);
  assert.equal(solarRay(0, 8).at(0).layer, 2);
});

test("일출과 일몰의 직사광 계산은 굴절 전 태양 중심을 쓴다", () => {
  const s = sky(place, date);
  for (const [at, sign] of [[s.rise, 1], [s.set, -1]]) {
    const alt = n => s.pos(at + n * sign, "Sun", false).alt;
    assert.ok(alt(0) < s.pos(at, "Sun").alt);
    assert.ok(alt(-15) < alt(0) && alt(0) < alt(15));
    assert.equal(solarRay(alt(0), 0).at(50), null);
    assert.ok(solarRay(alt(0), 5).at(50));
    assert.ok(solarRay(alt(15), 0).at(50));
  }
});

test("여명과 잔광의 분 단위 경계는 사계절과 촬영지별 태양 고도에 맞는다", () => {
  for (const p of [place, { lat: 33.25, lon: 126.5 }]) {
    for (const d of ["2026-03-20", "2026-06-21", "2026-09-23", "2026-12-20"]) {
      const astro = sky(p, d);
      for (const sunset of [false, true]) {
        const event = sunset ? astro.set : astro.rise;
        const windows = [5, 10].map(km => {
          const w = glowWindow(astro, sunset, km);
          assert.equal(sunset ? w.from : w.to, event);
          assert.ok(w.from <= w.mid && w.mid <= w.to);
          const edge = sunset ? w.to : w.from;
          const limit = -Math.acos(6371 / (6371 + km)) * 180 / Math.PI;
          assert.ok(astro.pos(edge, "Sun", false).alt >= limit);
          assert.ok(astro.pos(edge + (sunset ? 1 : -1), "Sun", false).alt < limit);
          return w;
        });
        assert.ok(windows[1].from <= windows[0].from && windows[1].to >= windows[0].to);
      }
    }
  }
});

test("중층과 상층은 각각 아래쪽 구름의 중첩 범위만 적용한다", () => {
  const w = { ...clear, low: 20, mid: 40, high: 80 };
  assert.deepEqual(glowCover(w, 5), { cover: 40, min: 20, max: 40 });
  assert.deepEqual(glowCover(w, 10), { cover: 80, min: 20, max: 60 });
  assert.equal(glowCover({ ...w, mid: 100 }, 10).max, 0);
  assert.equal(glowCover(undefined, 5), null);
  assert.equal(glowCover({ ...w, low: null }, 10), null);
  assert.equal(glowCover(clear, 10).cover, 0);
});

test("기상 풍향을 이동 방향으로 바꾸고 무풍과 결측을 구분한다", () => {
  assert.deepEqual([0,90,180,270,360].map(d => airFlow(d, 2).toward), [180,270,0,90,180]);
  assert.deepEqual(airFlow(null, 0), { toward: null, speed: 0 });
  for (const args of [[null,5],[20,null],[361,5],[-1,5],[20,-1],[NaN,2]])
    assert.equal(airFlow(...args), null);
});

test("운량은 정시 기준으로 비교하고 모델별 반전·결측을 보존한다", () => {
  const hours = [];
  [0, 90, 0].forEach((low,i) => {
    hours[16+i] = {gfs:{low, high:0}, ukmo:{low:100-low, high:0}};
  });
  const r = cloudTrend(hours, 17*60+15, 0);
  assert.deepEqual(r.gfs.samples.map(v => v.time), [960,1020,1080]);
  assert.equal(r.gfs.trend, "늘다가 감소");
  assert.equal(r.ukmo.trend, "줄다가 증가");
  assert.equal(cloudTrend(hours, 17*60, 2).gfs.trend, "변화 없음");
  assert.equal(cloudTrend(hours, 17*60+31, 0).gfs.trend, null);
  assert.equal(cloudTrend(undefined, 17*60, 1).ukmo.samples[0].cover, null);
});

test("기상청은 강수 상한만 적용하며 중복 감점하거나 결측을 대체하지 않는다", () => {
  const local = (w, lower, wet = true) => evaluateWindow([{ m: 0, w, ukmo: w,
    kma: {label:"단기", text:wet ? "비" : "강수 없음", wet, lower} }],0,true);
  assert.equal(local(clear, 1).rating, 2);
  assert.equal(local(clear, 0).rating, 4);
  assert.equal(local(clear, 0, false).rating, 5);
  assert.match(local(clear, 1).disagreement.conflict,/기상청 단기/);
  assert.equal(local(undefined, 1).rating, 0);
  for (const rain of [0.1,1,3]) {
    const w = { ...clear, rain };
    assert.equal(local(w,rain).rating,dual(w,w).rating);
    assert.equal(local(w,0,false).rating,dual(w,w).rating);
  }
});

test("촬영지별 계획에서 초단기 강수를 단기보다 우선한다", () => {
  const run = (row) => ({base:"202612201400",hours:Object.fromEntries(
    [16,17,18,19].map(h => [date.replaceAll("-","")+h+"00",row]))});
  const now = sky(place,date).start;
  const short = run({PCP:"강수없음"});
  assert.equal(plan(place,date,true,data,now,{short,ultra:null}).rating,5);
  const result = plan(place,date,true,data,now,{short,ultra:run({RN1:"1.0"})});
  assert.equal(result.rating,2);
  assert.match(result.factor,/초단기/);
});

test("구간 4점 상한이 원래 5점인 연속 구간과 대표 시각을 바꾸지 않는다", () => {
  for (const first of [{ rain: 0.1 }, { aod: null }]) {
    const slots = [0, 10, 20, 30, 40, 50, 60].map(m => {
      const w = m >= 50 ? { ...clear, low: 50 } : clear;
      return { m, w, ukmo: m === 0 ? { ...clear, ...first } : w };
    });
    const r = evaluateWindow(slots, 0, true);
    assert.deepEqual([r.rating, r.from, r.to, r.m], [4, 10, 40, 10]);
    assert.deepEqual(r.models.map(model => model.rating), [5, 5]);
  }
});

test("운량 합계와 미량 강수 경계에서 모델 상한은 평균 전 점수를 깎지 않는다", () => {
  const other = { ...clear, low: 62.5 };
  for (const values of [{ high: 99 }, { high: 100 }, { rain: 0.01 }]) {
    const r = dual({ ...clear, ...values }, other);
    assert.equal(r.rating, 4);
    assert.equal(r.models[0].points, values.rain ? 4.98 : 5);
    assert.equal(r.models[0].rating, values.high === 99 ? 5 : 4);
  }
  const severe = assess({ ...clear, rain: 1 }, true);
  assert.deepEqual([severe.points, severe.rating], [3, 2]);
});

test("기상청과 두 모델이 모두 강수를 예보해도 1mm 경계가 다르면 양방향으로 알린다", () => {
  for (const [rain, lower] of [[1, 0], [0.4, 1]]) {
    const w = { ...clear, rain };
    const kma = { label: "초단기", text: lower ? "1mm" : "1mm 미만", wet: true, lower };
    const r = evaluateWindow([{ m: 10, w, ukmo: w, kma }], 10, true);
    assert.equal(r.agreement, "예보 엇갈림");
    assert.match(r.disagreement.conflict, /기상청 초단기/);
    assert.equal(r.rating, 2);
  }
});

test("강수·시정 이견에는 단위와 소수점 한 자리만 표시한다", () => {
  assert.match(dual(clear, { ...clear, rain: 0.357 }).conflict, /0\.0 mm · UKMO 0\.4 mm/);
  assert.match(dual(clear, { ...clear, visibilityKm: 3.456 }).conflict, /30\.0 km · UKMO 3\.5 km/);
});

test("동점 근거는 모델 순서와 무관하게 원점수가 낮은 쪽을 따른다", () => {
  const worse = { ...clear, low: 12 };
  for (const r of [dual(clear,worse), dual(worse,clear)]) assert.equal(r.factor, "낮은 구름 12%");
});

test("심각한 이견 중 사건 시각에 가장 가까운 것을 표시한다", () => {
  const slots = [1.2, 0.1, 1.5].map((rain,i) => ({m:i*10, w:clear, ukmo:{...clear,rain}}));
  assert.equal(evaluateWindow(slots, 14, true).disagreement.m, 20);
});

test("계획은 주입한 천문 정보를 시간·촬영 목적 변경에도 재사용한다", () => {
  const astro = sky(place, date);
  for (const sunset of [true, false]) {
    const r = plan(place, date, sunset, data, astro.start + 60000, undefined, astro);
    assert.equal(r.astro, astro);
    assert.equal(r.at, sunset ? astro.set : astro.rise);
  }
});

test("기상청 격자별 갱신은 같은 버킷을 공유하고 6시간 밖에서는 단기만 조회한다", async t => {
  const { createGridLoader, domesticSchedule } = await vite.ssrLoadModule("/src/DomesticForecast.tsx");
  const load = createGridLoader();
  const calls = [];
  t.mock.method(globalThis, "fetch", async url => {
    calls.push(url);
    return Response.json({short:{}, ultra:url.includes("shortOnly") ? null : {}});
  });
  const next = "2026-12-21";
  const at = (d, time, refresh = 0) => domesticSchedule(d, Date.parse(date+"T"+time+"+09:00"), refresh);
  const a = "nx=60&ny=127", b = "nx=61&ny=127";
  const far = at(next,"17:04");
  assert.equal(far.ultra, null);
  assert.notEqual(at(next,"18:00").ultra, null);
  await Promise.all([load(a,far), load(a,far)]);
  await Promise.all([load(a,at(next,"17:05")), load(b,far)]);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(url => url.includes("shortOnly=1")));
  await load(a,at(date,"17:05"));
  await load(a,at(next,"17:05"));
  assert.equal(calls.length, 3);
  await load(a,at(date,"17:15"));
  await load(a,at(date,"17:15",1));
  assert.equal(calls.length, 5);
});

test("KIM은 같은 발표 주기의 재개와 동시 요청을 공유하며 실패 후 다시 조회한다", async t => {
  const { loadKim } = await vite.ssrLoadModule("/src/CloudMotion.tsx");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return calls === 1 ? new Response(null,{status:403}) : Response.json({issue:calls,samples:[]});
  });
  const load = (cycle, query="cloud") => loadKim(query, "test", cycle);
  await assert.rejects(load(1), /활용신청/);
  const [a,b] = await Promise.all([load(1),load(1)]);
  assert.equal(a,b);
  await load(1,"wind");
  assert.equal(await load(1), a);
  assert.notEqual(await load(2), a);
  assert.equal(calls, 4);
});

test("연직 에어로졸 투과율과 수평 시정은 독립적으로 표시한다", () => {
  assert.equal(skyClarity(0).transmission, 1);
  assert.ok(Math.abs(skyClarity(Math.log(2)).transmission - 0.5) < 1e-12);
  assert.equal(skyClarity(0.15).haze, "낮음");
  assert.equal(skyClarity(0.4).haze, "중간");
  assert.equal(skyClarity(0.65).haze, "높음");
  assert.equal(distantView(20).clarity, "양호");
  assert.equal(distantView(10).clarity, "제한적");
  assert.equal(distantView(2).clarity, "매우 제한적");
  assert.equal(distantView(0).loss, 3);
});

test("탁도와 시정 결측은 맑음으로 표시하지 않고 기존 감점과 보류를 유지한다", () => {
  for (const value of [null, -1, NaN, Infinity]) {
    assert.equal(skyClarity(value), null);
    assert.equal(distantView(value), null);
    assert.equal(assess({ ...clear, aod: value }, true).rating, 4);
    assert.equal(assess({ ...clear, visibilityKm: value }, true).rating, 0);
  }
  assert.equal(assess({ ...clear, aod: 0.4 }, true).points, 4.5);
  assert.equal(assess({ ...clear, aod: 0.65, visibilityKm: 14 }, true).points, 4);
});

test("층별 합이 100%여도 전운량으로 빈 하늘이 확인되면 5점이 가능하다", () => {
  const w = { ...clear, mid: 50, high: 50, total: 65 };
  const s = cloudScene(w);
  assert.deepEqual([s.min, s.max, s.gapMin, s.gapMax], [65, 65, 35, 35]);
  assert.equal(dual(w, w).rating, 5);
  const overcast = { ...w, total: 100 };
  assert.equal(dual(overcast, overcast).rating, 4);
  assert.equal(assess(overcast, true).points, assess(w, true).points);
  assert.equal(cloudScene({ ...w, low: 20 }).min, 45);
  assert.match(dual({ ...w, total: 50 }, overcast).disagreement.conflict, /전운량/);
});

test("전운량 결측·층별 모순은 겹침을 단정하지 않고 층별 범위를 유지한다", () => {
  for (const total of [undefined, null, 0, 39, 101, NaN]) {
    const s = cloudScene({ low: 10, mid: 40, high: 60, total });
    assert.equal(s.consistent, false);
    assert.deepEqual([s.min, s.max, s.gapMin, s.gapMax, s.open], [50, 90, 0, 40, false]);
  }
  const w = { ...clear, high: 80, total: 100 };
  assert.equal(dual(w, w).rating, 4);
  assert.equal(cloudScene({ ...clear, total: 0 }).gapMin, 100);
});

test("전운량만 보간하고 직달일사량의 정시 값과 실제 0을 보존한다", async t => {
  const hourly = { time: [0,1,2,3].map(h => date + "T0" + h + ":00") };
  const hourly_units = {};
  for (const [field, unit, values] of [
    ["cloud_cover", "%", [0, 80, null, 101]],
    ["direct_normal_irradiance_instant", "W/m²", [0, 91.3, null, -1]],
    ["cloud_cover_low", "%"], ["cloud_cover_mid", "%"], ["cloud_cover_high", "%"],
    ["wind_speed_10m", "m/s"], ["precipitation", "mm"],
  ]) {
    const key = field + "_gfs_global";
    hourly_units[key] = unit;
    hourly[key] = values ?? [0,0,0,0];
  }
  t.mock.method(globalThis, "fetch", async url => {
    if (url.includes("air-quality")) return Response.json([]);
    assert.match(url, /direct_normal_irradiance_instant/);
    return Response.json({ hourly, hourly_units });
  });
  const read = () => load([place], new AbortController().signal);
  const data = await read();
  const at = m => weather(place, date, m, data);
  assert.equal(at(0).dni, 0);
  assert.equal(at(30).total, 40);
  assert.equal(at(30).dni, undefined);
  assert.equal(at(60).dni, 91.3);
  assert.equal(at(90).total, null);
  assert.equal(at(180).total, null);
  assert.equal(at(180).dni, null);
  hourly_units.cloud_cover_gfs_global = "mm";
  hourly_units.direct_normal_irradiance_instant_gfs_global = "Wh/m²";
  const w = weather(place, date, 60, await read());
  assert.equal(w.total, null);
  assert.equal(w.dni, null);
});
