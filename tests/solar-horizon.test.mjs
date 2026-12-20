import test from "node:test";
import assert from "node:assert/strict";
import { Atmosphere, Refraction } from "astronomy-engine";
import { apparentAltitude, diskFraction, exposureWindows, solarDay } from "../scripts/solar-horizon.mjs";

function flat(height) {
  return { lat:37.5, lon:127, groundM:0, cameraM:1.5, flags:[],
    angles:new Float64Array(3600).fill(height) };
}
const sun = { az:0, alt:0, radius:0.267 };

test("수평선의 원분 면적 및 원반 위·아래 접선", () => {
  for (const x of [-1,-0.9,-0.5,0,0.3,0.95,1]) {
    const expected = (Math.acos(-x)+x*Math.sqrt(1-x*x))/Math.PI;
    const f = diskFraction(flat(0),{...sun,alt:x*sun.radius});
    assert.ok(Math.abs(f-expected) < 1e-10);
  }
});

test("북쪽을 가로지르는 경사 능선의 해석해와 원반 가장자리의 봉우리", () => {
  const h = flat(0);
  for (let i = -4; i <= 4; i++) h.angles[(i+3600)%3600] = 2*i/10;
  for (const az of [-0.04,0,0.04]) {
    const x = -2*az/(sun.radius*Math.sqrt(5));
    const expected = (Math.acos(-x)+x*Math.sqrt(1-x*x))/Math.PI;
    assert.ok(Math.abs(diskFraction(h,{...sun,az})-expected) < 1e-10);
  }
  const spike = flat(-1);
  spike.angles[2] = 1;
  const f = diskFraction(spike,sun);
  assert.ok(f>0.5 && f<1);
  spike.angles[2] = -Infinity;
  assert.equal(diskFraction(spike,sun),null);
});

test("초 단위 재차폐와 완전 노출 구간을 각각 보존하고 결측과 무노출을 구분한다", () => {
  const r = exposureWindows(0,60000,t => t < 11200 ? 0 : t < 15100 ? 0.5 :
    t < 21800 ? 0 : t < 30100 ? 1 : t < 50300 ? null : 0);
  assert.equal(r.status,"incomplete");
  assert.equal(r.visible.length,2);
  assert.equal(r.full.length,1);
  assert.deepEqual(r.visible[1],r.full[0]);
  assert.equal(r.missing[0].from,r.full[0].to);
  for (const [i,[from,to]] of [[11200,15100],[21800,30100]].entries()) {
    assert.ok(Math.abs(r.visible[i].from-from)<=50 && Math.abs(r.visible[i].to-to)<=50);
  }
  assert.equal(exposureWindows(0,60000,()=>0).status,"blocked");
});

test("한라산 고도에서 음의 태양 고도 보정을 유지하며 0° 경계를 연속 통과한다", () => {
  const density = Atmosphere(1947).density;
  let previous = -Infinity;
  for (let i=-2000;i<=2000;i++) {
    const a=i/1000, alt=apparentAltitude(a,density);
    if (a<=0) assert.equal(alt,a+Refraction("normal",a));
    if (a>=1) assert.equal(alt,a+density*Refraction("normal",a));
    assert.ok(alt>previous);
    previous=alt;
  }
});

test("같은 KST 날짜에 능선이 높으면 첫 노출은 늦고 마지막 노출은 빠르다", () => {
  const date="2026-03-20";
  const sea=solarDay(flat(0),date), hill=solarDay(flat(5),date);
  assert.equal(sea.rise,hill.rise);
  assert.equal(sea.set,hill.set);
  assert.ok(sea.rise < hill.morning.edge && hill.morning.edge < hill.morning.whole);
  assert.ok(hill.morning.whole < hill.noon && hill.noon < hill.evening.whole);
  assert.ok(hill.evening.whole < hill.evening.edge && hill.evening.edge < sea.set);
  assert.equal(hill.morning.visible[0].to,hill.noon);
  assert.equal(hill.evening.visible[0].from,hill.noon);
  assert.ok(hill.at(hill.morning.edge-100).fraction === 0);
  assert.ok(hill.at(hill.evening.edge+100).fraction === 0);
  const r = hill.at(hill.noon).radius;
  assert.ok(r>0.26 && r<0.28);
  assert.throws(()=>solarDay(flat(0),"2026-02-30"));
  assert.throws(()=>solarDay(flat(0),date,{pressurePa:80000}));
});

test("탐색 시작 전 노출을 일출로 만들지 않고 결측 지평선의 판정을 보류한다", () => {
  const h = flat(-10);
  const day = solarDay(h,"2026-03-20");
  assert.equal(day.morning.edge,null);
  assert.ok(day.morning.flags.includes("outsideSearch"));
  assert.equal(day.evening.edge,null);
  h.angles.fill(-Infinity);
  const missing = solarDay(h,"2026-03-20");
  assert.equal(missing.evening.status,"incomplete");
  assert.equal(missing.evening.edge,null);
});

test("해가 91° 능선에 가려졌다 다시 뜨는 날의 두 노출 구간을 분리한다", () => {
  const ridge = flat(0);
  ridge.angles.fill(5,910,920);
  const { morning, at } = solarDay(ridge,"2026-03-20");
  const [first,second] = morning.visible;
  assert.equal(morning.visible.length,2);
  assert.equal(morning.full.length,2);
  assert.ok(first.to < second.from);
  assert.equal(at((first.to+second.from)/2).fraction,0);
  assert.equal(morning.edge,first.from);
  assert.equal(morning.whole,morning.full[0].from);
});
