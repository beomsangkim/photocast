import test from "node:test";
import assert from "node:assert/strict";
import { observations, sky, compare } from "../scripts/check-asos.mjs";

test("관측 표에서 날짜·지점을 구분하고 운량 공란은 맑음으로 세지 않는다", () => {
  const row = (day, station, cloud) => `<tr>
    <td><a href="city-obs.do?tm=2026.12.${day}.7:00&amp;stn=${station}">07H</a></td>
    <td></td><td>20 이상</td><td>${cloud}</td><td>0</td><td>-1.3</td></tr>`;
  const html = "운량<br/>1/10 현재<br/>기온" + row(19,108,"&nbsp;") + row(18,108,0) + row(19,112,8);
  assert.deepEqual([...observations(html, "2026-12-19", "108")],
    [["2026-12-19T07:00", { cloud: null, temp: -1.3 }]]);
});

test("운량 반올림과 하늘상태 경계", () => {
  assert.deepEqual([0,54,55,84,85,100,null,-1,101].map(sky),
    ["1","1","3","3","4","4",null,null,null]);
});

test("동일 시각에 세 예보와 관측이 모두 있는 항목만 비교한다", () => {
  const time = ["2026-12-19T02:00", "2026-12-19T01:00"];
  const obs = new Map(time.map(t => [t, { cloud: 0, temp: 0 }]));
  const hourly = {
    time, cloud_cover_previous_day1_gfs_global: [100,0],
    cloud_cover_previous_day1_ukmo_global_deterministic_10km: [60,null],
    temperature_2m_previous_day1_gfs_global: [null,0],
    temperature_2m_previous_day1_ukmo_global_deterministic_10km: [1,-1],
  };
  const hours = { 202612190100: { SKY: "4", TMP: "0" }, 202612190200: { SKY: "1", TMP: "1" } };
  assert.deepEqual(compare(obs, hourly, hours), {
    cloud: [["02:00","1","1","4","3"]], temp: [[0,0,0,-1]],
  });
});

test("날씨누리의 한 자리 월일을 예보 날짜 형식으로 맞춘다", () => {
  const html = '운량<br/>1/10 현재<br/>기온<tr><td><a href="city-obs.do?tm=2026.1.7.8:00&amp;stn=108">7.08H</a></td><td></td><td></td><td>5</td><td></td><td>3</td></tr>';
  assert.equal(observations(html, "2026-01-07", "108").get("2026-01-07T08:00").cloud, 5);
});
