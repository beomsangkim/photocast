import { CloudMotion } from "./CloudMotion";
import { SunClouds } from "./SunClouds";
import { cloudScene, distantView, skyClarity } from "./rating";
import { spots, types } from "./Scenes";
import { Preview } from "./Landscape";
import { useState, useEffect, useMemo, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Body } from "astronomy-engine";
import {
  Aperture,
  MapPin,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Sunrise,
  Sunset,
  Star,
  Clock3,
  Sun,
  Moon,
  Cloud,
  Wind,
  CloudRain,
  Plus,
  X,
  LocateFixed,
  Compass,
  ArrowUpRight,
  RotateCw,
} from "lucide-react";
import {
  defaults,
  kst,
  clock,
  plan,
  sky,
  dir,
  weather,
  type Place,
} from "./forecast";
import { Sky, MoonDisk } from "./Sky";
import { hour, snapshot, updateForecast } from "./forecastCache";
import { grid } from "./kma";
import { DomesticForecast, useDomestic } from "./DomesticForecast";
import "./style.css";
const measure = (n: number | null, unit: string) =>
  n === null ? "자료 없음" : n.toFixed(1) + unit;

const titles = [
  "판단을 보류했어요",
  "촬영이 어려워요",
  "아쉬운 조건이에요",
  "무난한 날이에요",
  "찍기 좋아요",
  "찍기 아주 좋아요",
];
function viewText(km: number | null) {
  const view = distantView(km);
  return view ? `원경 ${view.clarity} · 시정 ${measure(km, " km")}` : "원경 판단 보류 · 시정 자료 없음";
}

function AirClarity({ aod, daylight }: { aod: number | null; daylight: boolean }) {
  const sky = skyClarity(aod);
  if (!sky || aod === null) return <p>하늘 탁도 판단 보류 · AOD 자료 없음</p>;
  return <>
    <p><b>하늘 탁도 {sky.haze}</b> · AOD {aod.toFixed(2)}</p>
    {daylight && sky.loss > 0 && <p>구름 사이로 드러난 하늘도 해 쪽은 희게 보일 수 있어요.</p>}
    <small>에어로졸만 고려한 수직 투과율 약 {Math.round(sky.transmission * 100)}% (550 nm).
      해 방향의 실제 투과율이나 하늘이 희게 보일 확률과는 달라요.</small>
  </>;
}

function coverRange(min: number, max: number) {
  if (min !== max) return Math.floor(min) + "–" + Math.ceil(max) + "%";
  if (min > 0 && min < 1) return "1% 미만";
  if (min > 99 && min < 100) return "99% 초과";
  return Math.round(min) + "%";
}

function CloudScene({ weather, note }: { weather: Parameters<typeof cloudScene>[0]; note?: string }) {
  const { min, max, gapMin, gapMax, consistent, note: scene } = cloudScene(weather);
  // 전운량과 빈 하늘을 각각 반올림하면 27.5% + 72.5%가 101%로 보인다.
  const total = weather.total;
  const gap = total == null ? null : total >= 1 && total <= 99 ? 100 - Math.round(total) : 100 - total;
  return <>
    <p>{total == null || gap == null ? "전운량 자료 없음" :
      <>전운량 {coverRange(total, total)} · 빈 하늘 {coverRange(gap, gap)}</>}</p>
    {!consistent && <p>층별 운량으로 추정한 빈 하늘 {coverRange(gapMin, gapMax)}</p>}
    <p>낮은 구름과 겹치지 않는 중·상층 구름 {coverRange(min, max)} · {scene}</p>
    {note && note !== scene && <p>{note}</p>}
  </>;
}

function Stars({ n }: { n: number }) {
  return (
    <span className="stars" role="img" aria-label={`5점 중 ${n}점, ${titles[n]}`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          size={18}
          strokeWidth={1.6}
          fill={i <= n ? "currentColor" : "none"}
          opacity={i <= n ? 1 : 0.58}
        />
      ))}
    </span>
  );
}
const read = () => {
  try {
    const stored: Place[] = JSON.parse(localStorage.pcSpots);
    return [
      ...defaults,
      ...stored.filter((p) => !defaults.some((d) => d.name === p.name)),
    ];
  } catch {
    return defaults;
  }
};
function App() {
  const [saved, setPlaces] = useState<Place[]>(read),
    [place, choose] = useState(saved[0]);
  const places = useMemo(
    () => (saved.includes(place) ? saved : [place, ...saved]),
    [place, saved],
  );
  const [custom, showCustom] = useState(false);
  const [opened, open] = useState(false);
  function showPicker(personal: boolean) {
    showCustom(personal);
    open(true);
    alert("");
    dialog.current?.showModal();
  }
  const [now, setNow] = useState(Date.now),
    today = kst(now);
  const [date, setDate] = useState(today),
    [sunset, mode] = useState(true),
    [lunar, focusMoon] = useState(false);
  const [sample, demo] = useState(false),
    [result, set] = useState(() => snapshot(places)),
    [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  const [kmaRefresh, retryKma] = useState(0);
  const refresh = useRef(() => {});
  const [manual, move] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, alert] = useState("");
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (sample) return;
    const c = new AbortController();
    let timer: number;
    async function reload(force = false) {
      clearTimeout(timer);
      const now = Date.now();
      const { stamps } = snapshot(places);
      const pending = places.filter(({ name }) =>
        force || !stamps[name] || kst(stamps[name]) !== kst(now) || now - stamps[name] >= hour,
      );
      let failed = false;
      if (pending.length) {
        setStatus("loading");
        try {
          failed = await updateForecast(
            pending,
            AbortSignal.any([c.signal, AbortSignal.timeout(10000)]),
          );
        } catch {
          failed = true;
        }
        if (c.signal.aborted) return;
      }
      const next = snapshot(places);
      set(next);
      setStatus(failed ? "failed" : "idle");
      const remaining = Object.values(next.stamps)
        .map((stamp) => stamp + hour - Date.now())
        .filter((ms) => ms > 0);
      timer = window.setTimeout(reload, Math.min(hour, ...remaining));
    }
    refresh.current = () => reload(true);
    set(snapshot(places));
    reload();
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [places, sample, today]);
  const stamp = result.stamps[place.name];
  const active = date >= today && date <= kst(now + 172800000);
  const domesticEnabled = active && !sample && location.protocol !== "file:";
  const states = useDomestic(places, date, now, kmaRefresh, domesticEnabled);
  const local = states[grid(place.lat, place.lon)];
  const skies = useMemo(() => places.map(p => sky(p, date)), [places, date]);
  const plans = useMemo(
    () =>
      places.map((p, i) =>
        plan(
          p,
          date,
          sunset,
          !active ? {} : sample ? null : result.data,
          now,
          domesticEnabled ? states[grid(p.lat, p.lon)]?.runs : undefined,
          skies[i],
        ),
      ),
    [date, places, skies, sunset, result, sample, active, now, states, domesticEnabled],
  );
  const { at, astro, kma, rating, note, factor, m, models, agreement, disagreement, from, to, past, missingAir } =
    plans.find((x) => x.p === place)!;
  const time = manual ?? at + (sunset ? -32 : 32);
  const { sun, moon, phase } = useMemo(() => ({
    sun: astro.pos(time, Body.Sun),
    moon: astro.pos(time, Body.Moon),
    phase: astro.phase(time),
  }), [astro, time]);
  const gfs = active
    ? weather(place, date, time, sample ? null : result.data)
    : undefined;
  const current = gfs ?? (active && !sample
    ? weather(place, date, time, result.data, "ukmo") : undefined);
  // 해가 떠 있는 쪽의 정시 예보만 비교한다.
  const lightHour = sunset ? Math.floor(at / 60) : Math.ceil(at / 60);
  const light = result.data[place.name]?.[date]?.[lightHour];
  const eventDaylight = m >= astro.rise && m <= astro.set;
  const air = models.find(model => model.weather?.aod != null)?.weather?.aod ?? null;
  const name = sunset ? "일몰" : "일출";
  function jump(v: number | null, m = false) {
    move(v);
    focusMoon(m);
  }
  function change(v: string) {
    if (v >= "1900-01-01" && v <= "2100-12-31") {
      setDate(v);
      jump(null);
    }
  }
  function select(p: Place) {
    choose(p);
    dialog.current?.close();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function save(p: Place) {
    const next = [...saved, p];
    setPlaces(next);
    localStorage.pcSpots = JSON.stringify(next);
    select(p);
  }
  const times = [
    [astro.rise, "일출"],
    [astro.set, "일몰"],
    [astro.moonrise, "달 뜰 때"],
    [astro.moonset, "달 질 때"],
  ] as const;
  const dateLabel = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(astro.start);
  return (
    <>
      <header>
        <div className="wrap bar">
          <strong>
            <Aperture size={29} />
            PhotoCast
          </strong>
          <div className="nav">
            <button
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            >
              출사 플래너
            </button>
            <button
              onClick={() =>
                document
                  .querySelector("#places")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
            >
              장소 비교
            </button>
          </div>
          <button className="pill" onClick={() => demo(!sample)}>
            <b className={sample ? "" : "live"} />
            {sample ? "예시 날씨" : "실제 예보"}
            <RotateCw size={14} />
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="toolbar">
          <button
            className="location"
            onClick={() => {
              alert("");
              showPicker(false);
            }}
          >
            <MapPin />
            {place.name}
            <ChevronDown size={20} />
          </button>
          <div className="date">
            <button
              aria-label="전날"
              onClick={() => change(kst(astro.start - 86400000))}
            >
              <ChevronLeft />
            </button>
            <label>
              <CalendarDays size={17} />
              {today === date ? "오늘 · " : ""}
              {dateLabel}
              <input
                aria-label="날짜 선택"
                type="date"
                value={date}
                min="1900-01-01"
                max="2100-12-31"
                onChange={(e) => {
                  if (e.target.validity.valid) change(e.target.value);
                }}
              />
            </label>
            <button
              aria-label="다음 날"
              onClick={() => change(kst(astro.start + 86400000))}
            >
              <ChevronRight />
            </button>
          </div>
          <div className="toggle">
            {[false, true].map((v) => (
              <button
                key={+v}
                aria-pressed={v === sunset}
                onClick={() => {
                  mode(v);
                  jump(null);
                }}
              >
                {v ? <Sunset /> : <Sunrise />}
                {v ? "일몰" : "일출"}
              </button>
            ))}
          </div>
        </div>
        {!sample && (
          <aside>
            <span role="status">
              {status === "loading" && "예보를 불러오는 중이에요. "}
              {status === "failed" && (stamp
                ? "갱신하지 못한 장소는 저장된 예보를 표시해요. "
                : "예보를 불러오지 못했어요. ")}
              {stamp && (
                <>예보 조회 {new Date(stamp).toLocaleString("ko-KR", {
                  timeZone: "Asia/Seoul",
                  month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
                })}</>
              )}
            </span>
            <button disabled={status === "loading"} onClick={() => { refresh.current(); retryKma(n => n + 1); }}>
              새로고침
            </button>
          </aside>
        )}
        <section className="hero">
          <div className="picture">
            <Sky
              place={place}
              w={current}
              astro={astro}
              sun={sun}
              moon={moon}
              phase={phase}
              lunar={lunar}
            />
            <div className="report">
              <div className="row">
                {rating > 0 && <Stars n={rating} />}
                <small>
                  {!active ? "천문 정보" : sample ? "예시 날씨" : agreement}{" "}
                  · {name} 기준
                </small>
              </div>
              <h1>
                {rating >= 4 ? (sunset ? "노을 " : "일출 ") : ""}
                {active ? titles[rating] : "해와 달의 위치"}
              </h1>
              <p>{active ? note : "이 날짜는 해와 달 정보만 볼 수 있어요."}</p>
              <div className="facts">
                <div>
                  <small>{name} 시각</small>
                  <strong>{clock(at)}</strong>
                </div>
                {!!rating && (
                  <div>
                    <small>
                      {past
                        ? "지난 촬영 시간"
                        : from === to
                          ? "짧은 구간"
                          : rating < 3
                          ? "살펴본 시간"
                          : "추천 촬영 시간"}
                    </small>
                    <strong>
                      {clock(from)}{from !== to && " – " + clock(to)}
                    </strong>
                  </div>
                )}
              </div>
            </div>
            <div className="switch">
              {[false, true].map((m, i) => (
                <button
                  key={i}
                  aria-pressed={m === lunar}
                  onClick={() => focusMoon(m)}
                >
                  {m ? <Moon /> : <Sun />}
                  {m ? "달" : "해"}
                </button>
              ))}
            </div>
            <small className="caption">
              {clock(time)} ·{" "}
              {current ? (sample ? "예시 날씨" : "예보 반영") : "날씨 미반영"} ·
              풍경 예시
            </small>
          </div>
          <div className="timeline">
            <div className="row">
              <Clock3 size={18} />
              <b>하늘 미리보기</b>
              <strong>{clock(time)}</strong>
              <button
                className="now"
                onClick={() => {
                  setDate(today);
                  jump(
                    Math.floor(((now + 32400000) % 86400000) / 60000),
                    lunar,
                  );
                }}
              >
                현재 시각
              </button>
            </div>
            <input
              type="range"
              aria-label="하늘 미리보기 시각"
              aria-valuetext={clock(time)}
              min="0"
              max="1439"
              value={time}
              onChange={(e) => move(+e.target.value)}
              style={{
                background:
                  "linear-gradient(90deg,#233659,#9978a6 " +
                  (astro.rise - 55) / 14.4 +
                  "%,#ffa659 " +
                  astro.rise / 14.4 +
                  "%,#ffdc87 " +
                  (astro.rise + 100) / 14.4 +
                  "%,#8cc9ed 50%,#ffd489 " +
                  (astro.set - 120) / 14.4 +
                  "%,#ff894d " +
                  astro.set / 14.4 +
                  "%,#81659b " +
                  (astro.set + 60) / 14.4 +
                  "%,#1d3055)",
              }}
            />
            <div className="ticks">
              {["00", "03", "06", "09", "12", "15", "18", "21", "24"].map(
                (h) => (
                  <span key={h}>{h}시</span>
                ),
              )}
            </div>
          </div>
        </section>
        {active && models.some((model) => model.weather) && (
          <details className="rating">
            <summary>
              {rating ? "별점 근거" : "예보 비교"} · {clock(m)} {factor}
              {missingAir && " · 탁도 자료 부족"}
            </summary>
            {!sample && <p>{kma
              ? `기상청 ${kma.label} · ${kma.text} · ${kma.base.slice(4,6)}/${kma.base.slice(6,8)} ${kma.base.slice(8,10)}:${kma.base.slice(10)} 발표${local?.stale ? " (갱신 실패, 이전 자료)" : ""}`
              : domesticEnabled && !local ? "기상청 강수 조회 중" : "이 시각 기상청 강수 자료 없음 · GFS와 UKMO로 평가"}</p>}
            {disagreement && <p><b>{clock(disagreement.m)} · {disagreement.conflict}</b></p>}
            <AirClarity aod={air} daylight={eventDaylight} />
            {models.map(({ name, weather: w, rating: n, note }) => (
              <div className="model" key={name}>
                <b>{sample ? "예시" : name} · {clock(m)} · {n ? n + "점" : "평가 보류"}</b>
                {w ? (
                  <>
                    <p>구름(낮음·중간·높음) {Math.round(w.low)}% · {Math.round(w.mid)}% · {Math.round(w.high)}%</p>
                    <p>강수 {w.rain.toFixed(1)} mm · {viewText(w.visibilityKm)}</p>
                    <CloudScene weather={w} note={note} />
                  </>
                ) : <p>이 시각의 자료가 없어요.</p>}
              </div>
            ))}
            {!sample && <div className="model">
              <b>{clock(lightHour * 60)} 정시 직달일사량 예보</b>
              <p>GFS {measure(light?.gfs?.dni ?? null, " W/m²")} · UKMO {measure(light?.ukmo?.dni ?? null, " W/m²")}</p>
              <small>햇빛에 수직인 면에 직접 닿는 빛이에요. 해가 낮아도 약해져요.
                구름 광학두께는 제공되지 않아 발색이나 별점 판단에는 쓰지 않아요.</small>
            </div>}
            <p>전운량이 없거나 층별 운량과 맞지 않으면 층별 범위도 표시해요.
              낮은 구름이 덮지 않은 비율을 1~5점으로 환산해요. 빈 하늘을 확인하기 어렵거나 전운량이 100%면 최대 4점이에요.
              하늘 전체의 비율로 해 쪽의 틈이나 발색 확률은 알 수 없어요. 별점은 시험 기준이에요.</p>
            {!sample && (
              <p>시각마다 GFS와 UKMO의 점수를 50%씩 반영한 뒤 반올림해요.
                기상청은 초단기 강수를 우선하고, 없으면 단기를 써요. 강수 예보가 있으면 최대 4점,
                세 예보 중 하나라도 1시간 강수량이 1 mm 이상이거나 GFS·UKMO 중 한쪽의 시정이 2 km 이하면 최대 2점이에요.
                기상청 강수는 상한에만 적용하고 추가로 감점하지 않아요. 강수확률은 참고용이에요.
                두 모델이 모두 5점이고 구간 내 큰 이견이 없을 때만 5점을 줘요.
                예보 일치도는 적중률을 뜻하지 않아요. 대기 탁도는 같은 자료를 사용해요.</p>
            )}
            <p>
              {name} 전후 30분을 10분 간격으로 살펴보고 가운데 등급을 표시해요.
              진행 중이면 남은 시간만 보고, 구간 상한을 적용하기 전 중앙 등급 이상이 가장 오래 이어지는 구간을 보여드려요.
            </p>
            <p>시정과 대기 탁도는 더 불리한 쪽만 반영해요.</p>
            {missingAir && <p>탁도가 없는 시각은 가능한 점수 중 낮은 쪽을 사용했어요.</p>}
          </details>
        )}
        {active && !sample && (
          <SunClouds key={[place.lat, place.lon, date, name].join("/")}
            place={place} date={date} at={at} astro={astro} name={name} data={result.data} now={now} />
        )}
        {active && !sample && <CloudMotion place={place} date={date} now={now} hours={result.data[place.name]?.[date]} at={at} name={name} />}
        <div className="cards">
          {[sun, moon].map((obj, i) => (
            <section key={i}>
              <button className="cardTitle" onClick={() => focusMoon(!!i)}>
                {i ? <Moon /> : <Sun />}
                {i ? "달" : "해"}의 위치
                <ArrowUpRight />
              </button>
              <div className="bodyrow">
                {i ? (
                  <div className="disk">
                    <MoonDisk sun={sun} moon={moon} f={phase.f} />
                  </div>
                ) : (
                  <div className="compass">
                    <span>북</span>
                    <i style={{ transform: "rotate(" + sun.az + "deg)" }} />
                    <Sun size={18} />
                  </div>
                )}
                <div>
                  <b>
                    {dir(obj.az)}쪽 {Math.round(obj.az) % 360}°
                  </b>
                  <p>
                    {obj.alt < 0
                      ? "지평선 아래"
                      : "높이 " + obj.alt.toFixed(1) + "°"}
                    {i
                      ? " · " +
                        phase.name +
                        " " +
                        Math.round(phase.f * 100) +
                        "%"
                      : ""}
                  </p>
                </div>
              </div>
              <div className="events">
                {times.slice(2 * i, 2 * i + 2).map(([m, title]) => (
                  <button
                    key={title}
                    disabled={m === null}
                    onClick={() => jump(m, !!i)}
                  >
                    {title} <b>{m === null ? "없음" : clock(m)}</b>
                  </button>
                ))}
              </div>
            </section>
          ))}
          <section>
            <h2>
              <Cloud />
              시간별 날씨 <small>{clock(time)}</small>
            </h2>
            {domesticEnabled && (
              <DomesticForecast state={local} date={date} time={time} />
            )}
            {current ? (
              <>
                {!sample && <small>촬영 분석 · {gfs ? "GFS" : "UKMO"}</small>}
                <div className="metrics">
                  {(
                    [
                      [Cloud, "낮은 구름", Math.round(current.low) + "%"],
                      [CloudRain, "1시간 강수", current.rain.toFixed(1) + " mm"],
                      [Wind, "바람", current.wind.toFixed(1) + " m/s"],
                    ] as const
                  ).map(([Icon, label, val]) => (
                    <div key={label}>
                      <Icon />
                      <small>{label}</small>
                      <b>{val}</b>
                    </div>
                  ))}
                </div>
                <details>
                  <summary>{sample ? "구름 더 보기" : "시정·대기질·이슬점과 구름 더 보기"}</summary>
                  <p>중간 높이 구름 {Math.round(current.mid)}% · 높은 구름 {Math.round(current.high)}%</p>
                  <CloudScene weather={current} />
                  {!sample && (
                    <>
                      <p>{viewText(current.visibilityKm)}</p>
                      <p>기온 {measure(current.temperature, "°C")} · 이슬점 {measure(current.dewPoint, "°C")}</p>
                      {current.temperature !== null && current.dewPoint !== null && (
                        <p>
                          기온과 이슬점 차이는 {Math.abs(current.temperature - current.dewPoint).toFixed(1)}°C예요.
                          차이가 작을수록 렌즈에 이슬이 맺히기 쉬워요.
                        </p>
                      )}
                      <AirClarity aod={current.aod} daylight={sun.alt >= 0} />
                      <small>대기질 출처 · <a href="https://open-meteo.com/en/docs/air-quality-api">CAMS Global / Open-Meteo</a></small>
                    </>
                  )}
                </details>
              </>
            ) : (
              <p>이 시각의 촬영 분석용 예보가 없어요.</p>
            )}
          </section>
        </div>
        <section id="places">
          <h2>
            <Compass />
            장소 비교 <small>장소별 {name} 전후 30분</small>
            <button onClick={() => showPicker(true)}>
              <Plus />
              장소 추가
            </button>
          </h2>
          {plans.map((x) => (
            <button
              className="place"
              key={x.p.name}
              aria-pressed={place === x.p}
              onClick={() => {
                select(x.p);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              <span>{x.p.name}</span>
              <span>
                {name} {clock(x.at)}
              </span>
              <span>
                {active ? x.factor : "천문 정보"}
                {active && !sample && <small className="agreement">{x.agreement}</small>}
              </span>
              {x.rating ? <Stars n={x.rating} /> : <span>—</span>}
            </button>
          ))}
        </section>
        <footer>
          {sample
            ? "예시 날씨로 체험 중이에요. 상단 버튼으로 실제 예보를 조회할 수 있어요."
            : "날씨 제공 "}{" "}
          {!sample && <a href="https://open-meteo.com/">Open-Meteo</a>} · 한국
          시간 기준 · 산이나 건물에 가릴 수 있어요.
        </footer>
      </main>
      <dialog ref={dialog} onClose={() => open(false)}>
        <h2>
          촬영 장소
          <button aria-label="닫기" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </h2>
        <div className="picker">
          <button aria-pressed={!custom} onClick={() => showCustom(false)}>
            전국 명소 15곳
          </button>
          <button aria-pressed={custom} onClick={() => showCustom(true)}>
            내 장소 · 추가
          </button>
        </div>
        {opened && !custom && (
          <div className="gallery">
            {spots.map((s, i) => (
              <button
                key={s.name}
                aria-pressed={s.name === place.name}
                onClick={() => select(i < 4 ? defaults[i] : s)}
              >
                <Preview scene={s.name} />
                <b>{s.name}</b>
                <small>
                  {s.region} · {s.type}
                </small>
              </button>
            ))}
          </div>
        )}
        {custom && (
          <>
            {saved.slice(4).map((p) => (
              <div className="row" key={p.name}>
                <button onClick={() => select(p)}>
                  <MapPin />
                  {p.name}
                </button>
                {!defaults.some((d) => d.name === p.name) && (
                  <button
                    aria-label={p.name + " 삭제"}
                    onClick={() => {
                      const list = saved.filter((v) => v !== p);
                      if (place === p) choose(list[0]);
                      setPlaces(list);
                      localStorage.pcSpots = JSON.stringify(list);
                    }}
                  >
                    <X />
                  </button>
                )}
              </div>
            ))}
            {saved.length < 10 ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = new FormData(e.currentTarget),
                    name = String(d.get("name")).trim();
                  if (
                    !name ||
                    spots.some((s) => s.name === name) ||
                    saved.some((p) => p.name === name)
                  )
                    return alert("다른 이름을 입력해 주세요.");
                  save({
                    name,
                    scene: String(d.get("scene")),
                    lat: Number(d.get("lat")),
                    lon: Number(d.get("lon")),
                  });
                  e.currentTarget.reset();
                }}
              >
                <fieldset>
                  <legend>기본 풍경</legend>
                  <div className="gallery">
                    {types.map((t, i) => (
                      <label key={t}>
                        <Preview scene={t} />
                        <span>
                          <input
                            type="radio"
                            name="scene"
                            value={t}
                            defaultChecked={i === 0}
                          />{" "}
                          {t}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <input
                  name="name"
                  required
                  maxLength={14}
                  placeholder="장소 이름"
                />
                <input
                  type="number"
                  required
                  name="lat"
                  min="33"
                  max="38.6"
                  step="any"
                  placeholder="위도 (33~38.6)"
                />
                <input
                  type="number"
                  required
                  name="lon"
                  min="124"
                  max="132"
                  step="any"
                  placeholder="경도 (124~132)"
                />
                <button
                  type="button"
                  onClick={() =>
                    navigator.geolocation?.getCurrentPosition(
                      ({ coords }) => {
                        const f = dialog.current!.querySelector("form")!;
                        f.lat.value = coords.latitude;
                        f.lon.value = coords.longitude;
                      },
                      () => alert("위치 권한을 확인해 주세요."),
                    )
                  }
                >
                  <LocateFixed />내 위치로 채우기
                </button>
                <button type="submit">장소 저장</button>
              </form>
            ) : (
              <p>저장한 장소를 삭제하면 다른 장소를 추가할 수 있어요.</p>
            )}
          </>
        )}
        {error}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
