import type { Weather } from "./forecast";

// 일출·일몰 풍경용 초기 가설. 현장 적중률로 보정한 기준은 아니다.
const rules = {
  base: 4.6, // 구름 없는 날도 색 변화를 담기에 유리하다.
  lowPerStar: 24, // 낮은 구름 24%p마다 1점. 지평선 부근 시야를 우선한다.
  litCloud: 28, bonus: 0.4, // 중·상층운 중 큰 값(%)에 비례해 작은 가산점.
  thickCloud: 65, thickPerStar: 45, // 넓게 덮이면(%) 빛 유입에 불리할 수 있다.
  rainPerStar: 0.5, wet: 1, // 직전 1시간 강수량(mm). 장비 보호가 필요한 비를 제한한다.
  clearKm: 20, poorKm: 2, visibilityLoss: 3, // 먼 풍경의 대비 손실을 근사한다.
  clearAod: 0.15, hazyAod: 0.65, aodLoss: 1, // 광역 대기 기둥 추정치라 영향은 작게 둔다.
  cloudGap: 25, // 낮은 구름 약 한 등급 차이(%p)
  upperGap: 50, // 빛을 받을 구름의 최대 피복률 차이(%p)
  scoreGap: 2, // 촬영 판단이 두 단계 이상 다르면 엇갈림으로 표시
  severeCap: 2, singleCap: 4, // 강수·저시정 상한과 단일 예보 상한.
};
const ramp = (x: number) => Math.max(0, Math.min(1, x));
const hold = (note: string) => ({ rating: 0, note, factor: "판단 보류" });

export function assess(w?: Weather, comparing = false) {
  if (!w || ![w.low, w.mid, w.high].every((n) => Number.isFinite(n) && n >= 0 && n <= 100) ||
      !Number.isFinite(w.rain) || w.rain < 0)
    return hold("구름이나 강수 예보가 부족해요.");
  const km = w.visibilityKm;
  if (km === null || !Number.isFinite(km) || km < 0)
    return hold("멀리 보이는 거리 예보가 부족해요.");

  const r = rules;
  const cloud = Math.max(w.mid, w.high);
  const low = w.low / r.lowPerStar;
  const thick = Math.max(0, cloud - r.thickCloud) / r.thickPerStar;
  const rain = w.rain / r.rainPerStar;
  const visibility = r.visibilityLoss * ramp((r.clearKm - km) / (r.clearKm - r.poorKm));
  // 탁도 누락 시 가능한 점수 하한을 쓴다. 나쁜 관측값을 빼도 추천이 강해지지 않는다.
  const aod = w.aod;
  const unknown = aod === null || !Number.isFinite(aod) || aod < 0;
  const haze = unknown ? r.aodLoss :
    r.aodLoss * ramp((aod - r.clearAod) / (r.hazyAod - r.clearAod));
  const points = r.base + r.bonus * ramp(cloud / r.litCloud)
    - low - thick - rain - Math.max(visibility, haze);
  const cap = w.rain >= r.wet || km <= r.poorKm ? r.severeCap
    : comparing && !unknown && !w.rain ? 5 : r.singleCap;
  const rating = Math.max(1, Math.min(cap, Math.round(points)));

  const worst = Math.max(low, thick, rain, visibility, haze);
  if (w.rain >= r.wet || (rain > 0 && rain === worst))
    return { rating, factor: `강수 ${w.rain.toFixed(1)} mm`, note: "강수가 예상돼요. 카메라 방수 커버를 챙겨 보세요." };
  if (km <= r.poorKm || (visibility > 0 && visibility === worst))
    return { rating, factor: `시정 ${km.toFixed(1)} km`, note: "먼 풍경이 흐려 보일 수 있어요. 가까운 피사체를 살려 보세요." };
  if (haze > 0 && haze === worst)
    return unknown
      ? { rating, factor: "탁도 자료 없음", note: "대기 탁도 자료가 없어 별점을 보수적으로 잡았어요." }
      : { rating, factor: `탁도 ${aod.toFixed(2)}`, note: "공기 중 입자 때문에 먼 풍경의 대비가 약해질 수 있어요." };
  if (thick > 0 && thick === worst)
    return { rating, factor: `중·상층 최대 ${Math.round(cloud)}%`, note: "중간 높이나 높은 구름이 넓게 퍼져 빛이 약해질 수 있어요." };
  const factor = `낮은 구름 ${Math.round(w.low)}%`;
  if (w.low >= r.lowPerStar || rating < 4)
    return { rating, factor, note: "낮은 구름이 해를 가릴 수 있어요." };
  return { rating, factor, note: cloud >= r.litCloud
    ? "낮은 구름이 적고, 위쪽 구름에 빛이 물들 수 있어요."
    : "구름이 적어 하늘의 색 변화를 담기 좋아요." };
}

type Slot = { m: number; w?: Weather; ukmo?: Weather };

function compare({ m, w, ukmo }: Slot, paired: boolean) {
  const complete = paired && !!w && !!ukmo && w.visibilityKm != null && ukmo.visibilityKm != null;
  const gfs = { ...assess(w, complete), weather: w, name: "GFS" };
  const met = { ...assess(ukmo, complete), weather: ukmo, name: "UKMO" };
  const models = paired ? [gfs, met] : [gfs];
  const base = { m, models, conflict: "" };
  if (!paired) return { ...base, ...gfs };
  if (!w || !ukmo || !gfs.rating || !met.rating) {
    const note = gfs.rating || met.rating
      ? "비교할 예보가 하나뿐이에요. 별점은 보류했어요."
      : gfs.note;
    return { ...base, ...hold(note) };
  }
  const lower = gfs.rating <= met.rating ? gfs : met;
  let conflict = "";
  if ((w.rain > 0) !== (ukmo.rain > 0))
    conflict = `강수가 있을지 예보가 엇갈려요. GFS ${w.rain} mm · UKMO ${ukmo.rain} mm`;
  else if (Math.abs(w.low - ukmo.low) >= rules.cloudGap)
    conflict = `낮은 구름의 양이 달라요. GFS ${Math.round(w.low)}% · UKMO ${Math.round(ukmo.low)}%`;
  else if (Math.abs(Math.max(w.mid, w.high) - Math.max(ukmo.mid, ukmo.high)) >= rules.upperGap)
    conflict = `중간·높은 구름 중 큰 값이 달라요. GFS ${Math.round(Math.max(w.mid, w.high))}% · UKMO ${Math.round(Math.max(ukmo.mid, ukmo.high))}%`;
  else if (Math.abs(gfs.rating - met.rating) >= rules.scoreGap)
    conflict = `촬영 조건 평가가 달라요. GFS ${gfs.rating}점 · UKMO ${met.rating}점`;
  return { ...base, ...lower, conflict };
}

export function evaluateWindow(slots: Slot[], at: number, paired = false) {
  const rows = slots.map((slot) => compare(slot, paired));
  const conflict = rows.find((s) => s.conflict);
  const missingAir = slots.some((s) => s.w?.aod === null || s.ukmo?.aod === null);
  // 창 안에 이견이 있거나 탁도 자료가 빠진 경우 최고 등급을 주지 않는다.
  if (conflict || missingAir) {
    for (const row of rows) row.rating = Math.min(row.rating, rules.singleCap);
  }
  const missing = rows.find((s) => !s.rating);
  const median = rows.map((s) => s.rating).sort((a, b) => a - b)[Math.floor((rows.length - 1) / 2)];
  let first = 0, len = 0, count = 0;
  rows.forEach((s, i) => {
    count = s.rating >= median ? count + 1 : 0;
    if (count > len) {
      len = count;
      first = i - count + 1;
    }
  });
  // 같은 등급이면 표시한 구간 안에서 사건 시각과 가장 가까운 근거를 우선한다.
  const inRun = (m: number) => m >= rows[first].m && m <= rows[first + len - 1].m;
  const representative = missing ?? rows.filter((s) => s.rating === median)
    .sort((a, b) => Number(inRun(b.m)) - Number(inRun(a.m)) ||
      Math.abs(a.m - at) - Math.abs(b.m - at))[0];
  return {
    ...representative,
    from: rows[first].m,
    to: rows[first + len - 1].m,
    missingAir,
    disagreement: missing ? undefined : conflict,
    agreement: !paired ? "예시" : missing ? "비교 자료 부족"
      : conflict ? "예보 엇갈림" : "예보 비슷함",
  };
}
