import type { precipitation } from "./kma";
import type { Weather } from "./forecast";

// 일출·일몰 풍경용 초기 가설. 현장 적중률로 보정한 기준은 아니다.
export const rules = {
  // 낮은 구름이 덮지 않은 면적 0~100%를 1~5점으로 선형 변환하는 임시 척도.
  // 해가 보일 확률이나 실제 사진 선호도를 의미하지 않는다.
  lowPerStar: 100 / (5 - 1),
  rainPerStar: 0.5, wet: 1, // 직전 1시간 강수량(mm). 장비 보호가 필요한 비를 제한한다.
  clearKm: 20, poorKm: 2, visibilityLoss: 3, // 먼 풍경의 대비 손실을 근사한다.
  clearAod: 0.15, hazyAod: 0.65, aodLoss: 1, // 광역 대기 기둥 추정치라 영향은 작게 둔다.
  cloudGap: 25, // 낮은 구름 약 한 등급 차이(%p)
  upperGap: 50, // 빛을 받을 구름의 최대 피복률 차이(%p)
  scoreGap: 2, // 촬영 판단이 두 단계 이상 다르면 엇갈림으로 표시
  severeCap: 2, singleCap: 4, // 강수·저시정 상한과 단일 예보 상한.
};
const ramp = (x: number) => Math.max(0, Math.min(1, x));
const hold = (note: string) => ({ rating: 0, points: 0, note, factor: "판단 보류" });

// 각 층을 같은 평면에 투영한 피복률로 가정한다. 층간 겹침은 예보에 없다.
// 위쪽 구름 중 하층운과 겹치지 않는 면적 (M ∪ H) \ L 의 가능한 최솟값·최댓값.
// https://confluence.ecmwf.int/spaces/FUG/pages/673550490/Section%2B2A.1.5.2%2BClouds
export function cloudScene({ low, mid, high, total }: Pick<Weather, "low" | "mid" | "high" | "total">) {
  // 같은 면에 투영했다면 max(L,M,H) ≤ 전운량 ≤ min(100,L+M+H).
  // 모델의 층 구분·반올림 때문에 맞지 않는 전운량은 겹침 추정에 쓰지 않는다.
  const lower = Math.max(low, mid, high);
  const upper = Math.min(100, low + mid + high);
  const valid = total != null && Number.isFinite(total) && total >= 0 && total <= 100;
  const consistent = valid && total >= lower && total <= upper;
  const min = (consistent ? total : lower) - low;
  const max = (consistent ? total : upper) - low;
  const gapMin = 100 - (consistent ? total : upper);
  const gapMax = 100 - (consistent ? total : lower);
  const open = gapMin > 0 && total !== 100;
  const layer = mid === high ? "중·상층" : mid > high ? "중층" : "상층";
  const note = valid && !consistent ? "전운량이 층별 범위를 벗어나 구름의 겹침을 판단하기 어려워요."
    : low === 100 ? "낮은 구름이 하늘을 덮어 위쪽 구름을 보기 어려워요."
    : !mid && !high ? "구름이 없는 곳에서 하늘의 색 변화와 실루엣을 담아 보세요."
    : !max ? "중·상층 구름이 낮은 구름에 가려져요."
    : !min ? "낮은 구름에 위쪽 구름이 가릴 수 있어요. 구름 사이의 틈을 살펴보세요."
    : !open ? "해 쪽에 틈이 생기면 넓은 구름에 빛이 물들 수 있어요."
    : layer + " 구름에 빛이 닿으면 하늘의 색과 구름결을 함께 담을 수 있어요.";
  return { min, max, gapMin, gapMax, open, note, consistent };
}

// CAMS는 연직 대기 전체, 모델별 시정은 수평 방향이다. 한쪽으로 다른 쪽을 추정하지 않는다.
export function skyClarity(aod: number | null) {
  if (aod === null || !Number.isFinite(aod) || aod < 0) return null;
  return {
    haze: aod <= rules.clearAod ? "낮음" : aod >= rules.hazyAod ? "높음" : "중간",
    // 550 nm 연직 경로에서 에어로졸만 고려한 직달광 투과율.
    transmission: Math.exp(-aod),
    loss: rules.aodLoss * ramp((aod - rules.clearAod) / (rules.hazyAod - rules.clearAod)),
  };
}

export function distantView(km: number | null) {
  if (km === null || !Number.isFinite(km) || km < 0) return null;
  return {
    clarity: km >= rules.clearKm ? "양호" : km <= rules.poorKm ? "매우 제한적" : "제한적",
    loss: rules.visibilityLoss * ramp((rules.clearKm - km) / (rules.clearKm - rules.poorKm)),
  };
}

export function assess(w?: Weather, comparing = false) {
  if (!w || ![w.low, w.mid, w.high].every((n) => Number.isFinite(n) && n >= 0 && n <= 100) ||
      !Number.isFinite(w.rain) || w.rain < 0)
    return hold("구름이나 강수 예보가 부족해요.");
  const km = w.visibilityKm;
  const view = distantView(km);
  if (km === null || !view)
    return hold("멀리 보이는 거리 예보가 부족해요.");

  const r = rules;
  const scene = cloudScene(w);
  const low = w.low / r.lowPerStar;
  const rain = w.rain / r.rainPerStar;
  const visibility = view.loss;
  // 탁도 누락 시 가능한 점수 하한을 쓴다. 나쁜 관측값을 빼도 추천이 강해지지 않는다.
  const aod = w.aod;
  const sky = skyClarity(aod);
  const unknown = aod === null || !sky;
  const haze = sky?.loss ?? r.aodLoss;
  const raw = 5 - low - rain - Math.max(visibility, haze);
  const cap = w.rain >= r.wet || km <= r.poorKm ? r.severeCap
    : comparing && scene.open && !unknown && !w.rain ? 5 : r.singleCap;
  const points = Math.max(1, Math.min(5, raw));
  const rating = Math.min(cap, Math.round(points));

  const worst = Math.max(low, rain, visibility, haze);
  if (w.rain >= r.wet || (rain > 0 && rain === worst))
    return { rating, points, factor: `강수 ${w.rain.toFixed(1)} mm`, note: "강수가 예상돼요. 카메라 방수 커버를 챙겨 보세요." };
  if (km <= r.poorKm || (visibility > 0 && visibility === worst))
    return { rating, points, factor: `시정 ${km.toFixed(1)} km`, note: "먼 풍경이 흐려 보일 수 있어요. 가까운 피사체를 살려 보세요." };
  if (haze > 0 && haze === worst)
    return unknown
      ? { rating, points, factor: "탁도 자료 없음", note: "대기 탁도 자료가 없어 별점을 보수적으로 잡았어요." }
      : { rating, points, factor: `탁도 ${aod.toFixed(2)}`, note: "공기 중 입자 때문에 하늘의 색이 옅어질 수 있어요." };
  const factor = `낮은 구름 ${Math.round(w.low)}%`;
  return { rating, points, factor, note: w.low >= r.lowPerStar
    ? "낮은 구름이 해를 가릴 수 있어요. 구름 사이의 틈을 살펴보세요."
    : scene.note };
}

type Slot = { m: number; w?: Weather; ukmo?: Weather; kma?: ReturnType<typeof precipitation> };

function compare({ m, w, ukmo, kma }: Slot, paired: boolean) {
  const complete = paired && !!w && !!ukmo && w.visibilityKm != null && ukmo.visibilityKm != null;
  const gfs = { ...assess(w, complete), weather: w, name: "GFS" };
  const met = { ...assess(ukmo, complete), weather: ukmo, name: "UKMO" };
  const models = paired ? [gfs, met] : [gfs];
  const base = { m, models, kma, conflict: "", severe: false };
  if (!paired) return { ...base, ...gfs };
  if (!w || !ukmo || !gfs.rating || !met.rating) {
    const note = gfs.rating || met.rating
      ? "비교할 예보가 하나뿐이에요. 별점은 보류했어요."
      : gfs.note;
    return { ...base, ...hold(note) };
  }
  // 날씨를 먼저 섞으면 한쪽의 두꺼운 구름이 발색에 좋은 구름으로 바뀔 수 있다.
  // 모델별 적중률 근거가 쌓이기 전에는 독립 평가한 점수를 같은 비중으로 반영한다.
  const points = (gfs.points + met.points) / 2;
  const wet = Math.max(w.rain, ukmo.rain) >= rules.wet;
  const fog = Math.min(w.visibilityKm!, ukmo.visibilityKm!) <= rules.poorKm;
  const strong = !!kma && kma.lower >= rules.wet;
  const severe = wet || fog || strong;
  const best = !kma?.wet && gfs.rating === 5 && met.rating === 5;
  const cap = severe ? rules.severeCap : best ? 5 : rules.singleCap;
  const rating = Math.min(cap, Math.round(points));
  const visibilityGap = Math.abs(Math.min(w.visibilityKm!, rules.clearKm) - Math.min(ukmo.visibilityKm!, rules.clearKm))
    >= (rules.clearKm - rules.poorKm) / rules.visibilityLoss; // 시정 감점 1점 차이
  const lowGap = Math.abs(w.low - ukmo.low) >= rules.cloudGap;
  const domesticGap = kma && (kma.wet !== (w.rain > 0) || kma.wet !== (ukmo.rain > 0)
    || (kma.wet && strong !== wet));
  const rainGap = domesticGap || (w.rain > 0) !== (ukmo.rain > 0) ||
    (w.rain >= rules.wet) !== (ukmo.rain >= rules.wet) ||
    Math.abs(w.rain - ukmo.rain) >= rules.rainPerStar;
  let conflict = "";
  if (rainGap)
    conflict = `강수 예보가 달라요. GFS ${w.rain.toFixed(1)} mm · UKMO ${ukmo.rain.toFixed(1)} mm` +
      (kma ? ` · 기상청 ${kma.label} ${kma.text}` : "");
  else if (visibilityGap || (w.visibilityKm! <= rules.poorKm) !== (ukmo.visibilityKm! <= rules.poorKm))
    conflict = `시정이 달라요. GFS ${w.visibilityKm!.toFixed(1)} km · UKMO ${ukmo.visibilityKm!.toFixed(1)} km`;
  else if (lowGap)
    conflict = `낮은 구름의 양이 달라요. GFS ${Math.round(w.low)}% · UKMO ${Math.round(ukmo.low)}%`;
  else if (Math.abs(w.mid - ukmo.mid) >= rules.upperGap)
    conflict = `중층 구름이 달라요. GFS ${Math.round(w.mid)}% · UKMO ${Math.round(ukmo.mid)}%`;
  else if (Math.abs(w.high - ukmo.high) >= rules.upperGap)
    conflict = `상층 구름이 달라요. GFS ${Math.round(w.high)}% · UKMO ${Math.round(ukmo.high)}%`;
  else if (w.total != null && ukmo.total != null && Math.abs(w.total - ukmo.total) >= rules.upperGap)
    conflict = `전운량이 달라요. GFS ${Math.round(w.total)}% · UKMO ${Math.round(ukmo.total)}%`;
  else if (Math.abs(gfs.rating - met.rating) >= rules.scoreGap)
    conflict = `촬영 조건 평가가 달라요. GFS ${gfs.rating}점 · UKMO ${met.rating}점`;

  // 강수·저시정의 직접 근거를 우선하고 동점이면 모델 순서에 의존하지 않는다.
  const reason = wet && w.rain !== ukmo.rain ? (w.rain > ukmo.rain ? gfs : met)
    : fog && w.visibilityKm !== ukmo.visibilityKm ? (w.visibilityKm! < ukmo.visibilityKm! ? gfs : met)
    : gfs.rating !== met.rating ? (rating === gfs.rating ? gfs : met)
    : gfs.points !== met.points ? (gfs.points < met.points ? gfs : met)
    : gfs.factor + gfs.note <= met.factor + met.note ? gfs : met;
  let { factor, note } = reason;
  if (conflict && !severe) {
    factor = `GFS ${gfs.rating}점 · UKMO ${met.rating}점`;
    note = rainGap ? "비에 대비해 방수 커버를 챙기고 출발 전 강수 예보를 확인하세요."
      : visibilityGap ? "시야가 얼마나 트일지 불확실해요. 가까운 피사체도 찾아두세요."
      : lowGap ? "낮은 구름이 해를 가릴지 불확실해요. 출발 전 해 쪽 하늘을 확인하세요."
      : conflict;
  }
  if (kma?.wet && (strong || !severe)) {
    factor = `기상청 ${kma.label} · ${kma.text}`;
    note = `기상청 ${kma.label}예보에 강수 소식이 있어요(${kma.text}). 장비 방수에 대비하세요.`;
  }
  return { ...base, rating, points, factor, note, conflict, severe };
}

export function evaluateWindow(slots: Slot[], at: number, paired = false) {
  const rows = slots.map((slot) => compare(slot, paired));
  const conflict = rows.filter(s => s.conflict).sort((a, b) =>
    Number(b.severe) - Number(a.severe) || Math.abs(a.m - at) - Math.abs(b.m - at))[0];
  const missingAir = slots.some((s) => s.w?.aod === null || s.ukmo?.aod === null);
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
    // 구간 상한은 시각별 강약과 추천 구간을 보존한 뒤 표시 등급에만 적용한다.
    rating: conflict || missingAir ? Math.min(representative.rating, rules.singleCap) : representative.rating,
    from: rows[first].m,
    to: rows[first + len - 1].m,
    missingAir,
    disagreement: missing ? undefined : conflict,
    agreement: !paired ? "예시" : missing ? "비교 자료 부족"
      : conflict ? "예보 엇갈림" : "예보 비슷함",
  };
}
