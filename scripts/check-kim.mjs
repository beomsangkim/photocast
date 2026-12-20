import { layers, fetchKim, utcHour } from "./kim.mjs";
// node --use-env-proxy scripts/check-kim.mjs [위도 경도]
// KIM 전구모델의 직전 6시간 주기 발표분을 확인한다. 모든 요청 시각은 UTC다.
const key = process.env.KMA_HUB_AUTH_KEY?.trim();
if (!key) throw Error("KMA_HUB_AUTH_KEY 설정이 필요합니다.");
const [lat, lon] = process.argv.slice(2).map(Number);
const point = lat === undefined ? { lat: 37.526, lon: 127.311 } : { lat, lon };
if (!(point.lat >= 32 && point.lat <= 44 && point.lon >= 123 && point.lon <= 133))
  throw Error("국내 촬영지의 위도와 경도를 입력하세요.");

const hour = 3600000;
const start = Math.floor(Date.now() / (6 * hour)) * 6 * hour;
const tm = utcHour(start - 6 * hour);
console.log("KIMG", tm, "UTC", point);
console.log("예보시각 KST", ...layers);
for (let offset = 3; offset <= 72; offset += 18) {
  const times = Array.from({ length: 6 }, (_, i) => start + (offset + 3 * i) * hour);
  let samples;
  try {
    samples = await fetchKim(point, tm, times, key);
  } catch (error) {
    console.error(error.status ?? error.name, error.status === 403 ? "산업특화 → 에너지 → 태양광 6번 활용신청을 확인하세요." : "조회 실패");
    process.exitCode = 1;
    break;
  }
  for (const sample of samples) {
    const values = layers.map(layer => sample[layer]);
    console.log(utcHour(sample.time + 9 * hour), "KST", ...values);
    if (values.includes(null)) process.exitCode = 1;
  }
}
