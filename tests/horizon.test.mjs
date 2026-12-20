import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { createDem, decodeBlockFloat32, gridPoint, parseHeader, terrainAngle, tileName } from "../scripts/dem.mjs";
import { blocksFor, computeHorizon, decodeHorizon, encodeHorizon, inspectOrigin, loadBlocks,
  localPoint, maxLevel, ridgeHeight, sampleHorizon } from "../scripts/horizon.mjs";

const lat = 37, lon = 127, x = lon*3600, y = lat*3600;
const options = { lat, lon, maxM: 1500, upperM: 1000 };
const zero = new Float32Array(1024*1024);

function synthetic(samples = []) {
  const blocks = new Map();
  const key = (w,n,id) => [w,n,id].join("/");
  function address(a,b) {
    const { west,north,col,row } = gridPoint(a,b);
    return [key(west,north,(row>>10)*4 + (col>>10)), (row%1024)*1024+col%1024];
  }
  for (const [dx,dy,z] of samples) {
    const [id,i] = address(x+dx,y+dy);
    if (!blocks.has(id)) blocks.set(id,zero.slice());
    blocks.get(id)[i] = z;
  }
  return {
    point(a,b) {
      const [id,i] = address(a,b);
      return (blocks.get(id) ?? zero)[i];
    },
    block(w,n,id) { return blocks.get(key(w,n,id)) ?? zero; },
  };
}

async function fixture(samples, config = {}) {
  const dem = synthetic(samples);
  const opts = { ...options,...config };
  const origin = await inspectOrigin(dem,opts);
  const blocks = await loadBlocks(dem,blocksFor(opts.lat,opts.lon,opts.maxM));
  return { origin, blocks, run: extra => computeHorizon(blocks,origin,{...opts,...extra}) };
}

test("1947m 수면 지평선은 음수이고 100km 밖의 접선과 탐색 한계를 구분한다", async () => {
  const r = 6371000/0.87;
  const dip = Math.acos(r/(r+1947));
  assert.ok(r*dip > 100000);
  const origin = await inspectOrigin(synthetic(), {lat,lon,groundM:1947,cameraM:0});
  // Only the north arc is needed to test the analytic tangent at ~169 km.
  const north = d => ({ x, y:y+Math.round(d*3600*180/Math.PI/6371000), w:1,h:1,data:zero });
  const h = computeHorizon([north(r*dip)],origin,{lat,lon,maxM:180000});
  assert.ok(Math.abs(h.angles[0]+dip*180/Math.PI) < 1e-7);
  const limited = computeHorizon([north(99980)],origin,{lat,lon,upperM:3000});
  assert.ok(limited.angles[0] < 0 && limited.angles[0] < h.angles[0]);
  assert.ok(limited.flags.includes("maxRangeLimit"));
});

test("정수 경계 3×3 통계와 이웃 타일의 단일 셀 봉우리, 방위각 폭", async () => {
  const { origin, run } = await fixture([[0,0,50],[-1,1,4],[1,-1,-2],[-10,0,80],[0,10,120]],
    { groundM:0 });
  assert.deepEqual([origin.min,origin.median,origin.max,origin.iqr,origin.centre],[-2,0,50,0,50]);
  assert.ok(origin.outlier);
  assert.equal(origin.observerM,1.5);
  const h = run();
  for (const i of [0,1,3599,2700]) assert.ok(h.angles[i] > 10);
  assert.ok(Math.abs(ridgeHeight(h.angles[2700],h.dists[2700],1.5)-80)<1e-6);
  assert.equal(h.angles.length,3600);
  assert.ok(!h.flags.includes("missingBins"));
});

test("해상 미등재, 미공개 육지, 등재 타일 실패를 구분하며 원점 결측을 보류한다", async () => {
  const tile = tileName(36,127);
  const sea = createDem({tiles:new Set()});
  const origin = await inspectOrigin(sea,{lat,lon});
  assert.equal(origin.centre,0);
  assert.ok(origin.flags.includes("possibleWater") && sea.flags.has("oceanTile"));
  assert.equal(sea.stats.ocean,4);
  const missing = createDem({tiles:new Set(), land:new Set([tile])});
  await assert.rejects(missing.point(x,y), /land/);
  let calls = 0;
  const failed = createDem({tiles:new Set([tile]), range:async () => { calls++; throw Error("404"); }});
  await assert.rejects(Promise.all([failed.point(x,y),failed.point(x,y)]), /404/);
  assert.equal(calls,1);
  await assert.rejects(failed.point(x,y), /404/);
  assert.equal(calls,2);
  await assert.rejects(inspectOrigin(synthetic([[0,0,NaN]]),{lat,lon}), /missing/);
});

test("근거리 60/90/100m 컷오프가 62m와 93m의 장애물을 구분한다", async () => {
  const { run } = await fixture([[0,1,300],[0,2,60],[0,3,35]]);
  const [a,b,c] = [60,90,100].map(minM => run({minM}));
  assert.equal(Math.round(a.dists[0]),62);
  assert.equal(Math.round(b.dists[0]),93);
  assert.ok(a.angles[0]>b.angles[0] && b.angles[0]>c.angles[0] && c.angles[0]<0);
});

test("실제로 가지치기한 결과가 전수 탐색 3600개 각도·거리와 완전히 같다", async () => {
  const peaks = [];
  for (let a=0; a<360; a+=10) peaks.push([Math.round(6*Math.sin(a*Math.PI/180)),Math.round(6*Math.cos(a*Math.PI/180)),100]);
  const { run } = await fixture(peaks,{maxM:10000,upperM:130});
  const base = run({prune:false}), fast = run();
  assert.ok(fast.skipped > 0 && fast.visited < base.visited);
  assert.deepEqual(fast.angles,base.angles);
  assert.deepEqual(fast.dists,base.dists);
  assert.equal(run({upperM:undefined}).skipped,0);
});

test("ENU 투영을 100km까지 대원 순방향 식의 거리·방위와 대조한다", () => {
  const rad = Math.PI/180, p = lat*rad;
  for (const d of [90,15000,99999,100000]) {
    for (let az=0; az<360; az+=15) {
      const t=d/6371000, a=az*rad;
      const q=Math.asin(Math.sin(p)*Math.cos(t)+Math.cos(p)*Math.sin(t)*Math.cos(a));
      const dl=Math.atan2(Math.sin(a)*Math.sin(t)*Math.cos(p),Math.cos(t)-Math.sin(p)*Math.sin(q));
      const r=localPoint(lat,lon,q/rad,lon+dl/rad);
      assert.ok(Math.abs(r.d-d)<1e-6);
      assert.ok(Math.abs((r.az-az+540)%360-180)<1e-7);
    }
  }
});

test("h1은 음수, 0°, 결측과 거리 포화를 보존하며 북쪽을 순환 보간한다", () => {
  const angles = new Float64Array(3600), dists = new Float64Array(3600).fill(90);
  angles[3599] = -2.12;
  angles[0] = 4.12;
  angles[10] = -Infinity;
  dists[10] = 0;
  dists[12] = 700000;
  const json = encodeHorizon({angles,dists});
  const h = decodeHorizon(json);
  assert.deepEqual(h.angles,angles);
  assert.equal(h.dists[12],655350);
  assert.equal(h.dists[10],0);
  assert.equal(Buffer.from(json.angles,"base64").readInt16LE(20),-32768);
  assert.equal(sampleHorizon(h,359.95),1);
  assert.equal(sampleHorizon(h,-0.05),1);
  assert.equal(sampleHorizon(h,0.95),null);
  assert.equal(sampleHorizon(h,1.05),null);
  assert.equal(sampleHorizon(h,0.9),0);
  assert.deepEqual(encodeHorizon(h),json);
  assert.throws(() => decodeHorizon({...json,dists:""}));
});

test("COG 블록 복호화, 짧은 디렉터리와 3×3 Max 경계 보존", () => {
  const buf = Buffer.from([73,73,42,0,8,0,0,0]);
  assert.throws(() => parseHeader(buf),/short/);
  const data = decodeBlockFloat32(deflateSync(Buffer.alloc(4194304)));
  assert.ok(data instanceof Float32Array && data.length === 1024*1024);
  data[1024+2] = 37;
  data[1023] = 91;
  const max = maxLevel({w:1024,h:3,data});
  assert.equal(max.data[0],37);
  assert.equal(max.data.at(-1),91);
  assert.ok(terrainAngle(100,1.5,37)>0);
});
