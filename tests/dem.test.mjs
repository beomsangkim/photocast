import { test } from "node:test";
import assert from "node:assert/strict";
import { Refraction } from "astronomy-engine";
import { createDem, decodeRow, parseHeader, terrainAngle, tileName } from "../scripts/dem.mjs";
import { readRange, sunrise } from "../scripts/check-dem.mjs";

test("한국 GLO-30은 도 단위 남서 모서리로 이름을 정한다", () => {
  assert.equal(tileName(37.99, 127.99), "Copernicus_DSM_COG_10_N37_00_E127_00_DEM");
  assert.match(tileName(38, 128), /N38_00_E128_00/);
  assert.throws(() => tileName(127, 37));
});

test("원해상도 IFD의 PixelIsPoint, 부호화, 축척과 블록 배열을 확인한다", async () => {
  const buf = Buffer.alloc(700);
  buf.write("II");
  buf.writeUInt16LE(42, 2);
  buf.writeUInt32LE(8, 4);
  const fields = [
    [256,3600], [257,3600], [258,32], [259,8], [277,1], [317,3], [339,3],
    [322,1024], [323,1024], [324,256,4,16], [325,320,4,16],
    [33550,384,12,3], [33922,408,12,6], [34735,456,3,12],
  ];
  buf.writeUInt16LE(fields.length, 8);
  fields.forEach(([tag, value, type = 3, count = 1], i) => {
    const p = 10 + i * 12;
    buf.writeUInt16LE(tag, p);
    buf.writeUInt16LE(type, p+2);
    buf.writeUInt32LE(count, p+4);
    buf.writeUInt32LE(value, p+8);
  });
  buf.writeUInt32LE(1234567, 256);
  buf.writeDoubleLE(1/3600, 384);
  buf.writeDoubleLE(1/3600, 392);
  buf.writeDoubleLE(127, 432);
  buf.writeDoubleLE(38, 440);
  [1,1,0,2,1025,0,1,2,2048,0,1,4326].forEach((v,i) => buf.writeUInt16LE(v,456+i*2));
  const h = parseHeader(buf);
  assert.deepEqual([h.west,h.north,h.dx,h.offsets[0]], [127,38,1/3600,1234567]);
  assert.throws(() => parseHeader(buf.subarray(0, 290)), /short/);
  const dem = createDem({
    tiles: new Set([tileName(37,127)]),
    range: async () => ({ buf,total:2000000 }),
  });
  assert.equal((await dem.block(127,38,1))[0],0);
  assert.ok(dem.flags.has("sparseZero"));
  await assert.rejects(dem.block(127,38,0), /invalid block/);
  buf.writeDoubleLE(1/3600 + 1e-13,384);
  assert.doesNotThrow(() => parseHeader(buf));
  buf.writeUInt16LE(34735,466);
  assert.throws(() => parseHeader(buf), /unsupported/);
  buf.writeUInt16LE(0,466);
  buf.writeUInt16LE(2,468);
  assert.throws(() => parseHeader(buf), /unsupported/);
  buf.writeUInt16LE(1,468);
  buf.writeUInt16LE(1, 470);
  assert.throws(() => parseHeader(buf), /unsupported/);
});

test("Predictor 3 바이트 평면과 결측·실제 0을 구분한다", () => {
  // Big-endian float planes for 1, -2, 0, NaN before horizontal differencing.
  const raw = Buffer.from([63,192,0,127,128,0,0,192,0,0,0,0,0,0,0,0]);
  for (let i = raw.length-1; i > 0; i--) raw[i] -= raw[i-1];
  assert.deepEqual(decodeRow(raw,4,0), [1,-2,0,null]);
  assert.throws(() => decodeRow(raw,4,1), /short/);
});

test("Range 무시, 다른 오프셋과 짧은 본문은 타일로 처리하지 않는다", async t => {
  const mock = t.mock.method(globalThis, "fetch");
  for (const [status, range, body] of [[200,"","ab"],[206,"bytes 1-2/8","ab"],[206,"bytes 0-1/8","a"]]) {
    mock.mock.mockImplementation(async () => new Response(body, { status, headers: { "Content-Range": range } }));
    await assert.rejects(readRange("https://example.org", 0, 2), /range/);
  }
});

test("같은 높이의 지평선은 음수이고 지상 굴절이 강할수록 높아진다", () => {
  const d = 50000;
  assert.ok(Math.abs(terrainAngle(d,0,0,0) + d/6371000/2*180/Math.PI) < 1e-9);
  const angles = [0.07,0.13,0.20].map(k => terrainAngle(d,100,700,k));
  assert.ok(angles[0] < angles[1] && angles[1] < angles[2]);
  assert.throws(() => terrainAngle(0,0,1));
  assert.throws(() => terrainAngle(d,null,1));
});

test("고도만 변경한 경우와 수평선 하강을 적용한 경우의 일출 방향이 다르다", () => {
  const rise = (h, above) => sunrise(33.36167,126.52917,h,above,"2026-06-21");
  const base = rise(0), plateau = rise(1947), sea = rise(1947,1947);
  assert.ok(plateau.time - base.time > 31000 && plateau.time - base.time < 34000);
  assert.ok(sea.time < base.time);
  assert.ok(base.normal - base.riseLift > 0.04 && base.normal - base.riseLift < 0.06);
  assert.ok(Math.abs(Refraction("normal",-2) - Refraction("normal",-1)*88/89) < 1e-10);
  assert.ok(Math.abs(plateau.normal - Refraction("normal",plateau.geometric)) < 1e-8);
});
