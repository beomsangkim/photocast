import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const vite = await createServer({ cacheDir: "node_modules/.vite-rating-test", server: { middlewareMode: true, hmr: false } });
after(() => vite.close());
const { assess, evaluateWindow } = await vite.ssrLoadModule("/rating.ts");
const { defaults, plan, sky, weather } = await vite.ssrLoadModule("/forecast.ts");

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
  const poor = { ...clear, low: 85 };
  for (const r of [dual(clear, poor), dual(poor, clear)]) {
    assert.equal(r.rating, 1);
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

test("모델마다 좋은 시간이 다르면 같은 시각의 낮은 등급을 먼저 취한다", () => {
  const bad = { ...clear, low: 99 };
  const r = evaluateWindow([
    { m: 0, w: clear, ukmo: bad },
    { m: 10, w: clear, ukmo: clear },
    { m: 20, w: bad, ukmo: clear },
  ], 10, true);
  assert.equal(r.rating, 1);
});
