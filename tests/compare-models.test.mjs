import test from "node:test";
import assert from "node:assert/strict";
import { fit, scores, totalCloud } from "../scripts/compare-models.mjs";

test("KIM 전운량은 전날 같은 UTC 시각과 비율 단위를 확인해 한 번만 환산한다", () => {
  const valid = Date.parse("2026-01-01T09:00:00+09:00");
  const body = "2025123100 2026010100 37 0 6.30000e-01 tcld(1)\n#7777END";
  assert.equal(totalCloud(body, valid), 63);
  assert.equal(totalCloud(body.replace("6.30000e-01", "0"), valid), 0);
  for (const bad of ["# ERROR", body.replace("tcld(1)", "tcld(%)"), body.replace("2025123100", "2025123112"),
    body.replace("2026010100", "2026010106"), body.replace("6.30000e-01","-999"), body + "\n" + body])
    assert.throws(() => totalCloud(bad, valid));
});

test("공통 표본에서 MAE·편향·RMSE와 가중치 순서를 검증한다", () => {
  const rows = [{observed:20,kim:20,pair:[10,50]}, {observed:40,kim:40,pair:[40,20]}];
  assert.deepEqual(scores(rows,[0,1,0]), {mae:5,bias:-5,rmse:Math.sqrt(50)});
  assert.deepEqual(fit(rows), [1,0,0]);
  assert.throws(() => scores([], [1,0,0]));
  const tie = [{observed:30,kim:30,pair:[30,30]}];
  assert.deepEqual(fit(tie), [1/3,1/3,1/3]);
});
