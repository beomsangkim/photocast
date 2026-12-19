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
  dir,
  weather,
  load,
  type Place,
  type Data,
} from "./forecast";
import { Sky, MoonDisk } from "./Sky";
import "./style.css";
const titles = [
  "판단을 보류했어요",
  "촬영이 어려워요",
  "아쉬운 조건이에요",
  "무난한 날이에요",
  "찍기 좋아요",
  "찍기 아주 좋아요",
];
function Stars({ n }: { n: number }) {
  return (
    <span className="stars" aria-label={"5점 중 " + n + "점"}>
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
  const [sample, demo] = useState(true),
    [result, set] = useState<{ data: Data; stamp: number } | null>(null),
    [status, msg] = useState(""),
    [refresh, retry] = useState(0);
  const [manual, move] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, alert] = useState("");
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (sample) {
      set(null);
      return;
    }
    const c = new AbortController();
    async function reload() {
      msg("예보를 불러오는 중이에요");
      try {
        const data = await load(
          places,
          AbortSignal.any([c.signal, AbortSignal.timeout(10000)]),
        );
        if (!c.signal.aborted) {
          set({ data, stamp: Date.now() });
          msg("");
        }
      } catch {
        if (!c.signal.aborted) {
          set(null);
          msg("예보를 불러오지 못했어요");
        }
      }
    }
    reload();
    const id = setInterval(reload, 3600000);
    return () => {
      clearInterval(id);
      c.abort();
    };
  }, [places, sample, refresh, today]);
  const active = date >= today && date <= kst(now + 172800000);
  const plans = useMemo(
    () =>
      places.map((p) =>
        plan(
          p,
          date,
          sunset,
          !active ? {} : sample ? null : (result?.data ?? {}),
        ),
      ),
    [date, places, sunset, result, sample, active],
  );
  const { at, astro, rating, w, from, to } = plans.find((x) => x.p === place)!;
  const time = manual ?? at + (sunset ? -32 : 32),
    sun = astro.pos(time, Body.Sun),
    moon = astro.pos(time, Body.Moon),
    phase = astro.phase(time);
  const current = active
    ? weather(place, date, time, sample ? null : (result?.data ?? {}))
    : undefined;
  const past = astro.start + to * 60000 < now;
  const name = sunset ? "일몰" : "일출";
  const note = !active
    ? "이 날짜는 해와 달 정보만 볼 수 있어요."
    : !rating
      ? "날씨 정보가 부족해요."
      : w!.rain > 0
        ? "비가 예상돼요. 카메라 방수 커버를 챙겨 보세요."
        : w!.low > 50
          ? "낮은 구름이 해를 가릴 수 있어요."
          : w!.low > 24
            ? "낮은 구름 사이로 해가 보일 수 있어요."
            : Math.max(w!.mid, w!.high) > 20
              ? "낮은 구름이 적고, 높은 구름에 빛이 물들 수 있어요."
              : "맑은 하늘의 색 변화를 담아 보세요.";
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
            {status}{" "}
            {result &&
              "예보 조회 " +
                new Date(result.stamp).toLocaleTimeString("ko-KR", {
                  timeZone: "Asia/Seoul",
                })}{" "}
            <button onClick={() => retry(refresh + 1)}>새로고침</button>
          </aside>
        )}
        <section className="hero">
          <div className="picture">
            <Sky
              place={place}
              w={current}
              astro={astro}
              time={time}
              lunar={lunar}
            />
            <div className="report">
              <div className="row">
                {rating > 0 && <Stars n={rating} />}
                <small>
                  {!active ? "천문 정보" : sample ? "예시 날씨" : "Open-Meteo"}{" "}
                  · {name} 기준
                </small>
              </div>
              <h1>
                {rating >= 4 ? (sunset ? "노을 " : "일출 ") : ""}
                {active ? titles[rating] : "해와 달의 위치"}
              </h1>
              <p>{note}</p>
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
                        : rating < 3
                          ? "살펴본 시간"
                          : "추천 촬영 시간"}
                    </small>
                    <strong>
                      {clock(from)} – {clock(to)}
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
            {current ? (
              <>
                <div className="metrics">
                  {(
                    [
                      [Cloud, "낮은 구름", Math.round(current.low) + "%"],
                      [CloudRain, "1시간 비", current.rain.toFixed(1) + " mm"],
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
                  <summary>구름 더 보기</summary>중간 높이{" "}
                  {Math.round(current.mid)}% · 높은 구름{" "}
                  {Math.round(current.high)}%
                </details>
              </>
            ) : (
              <p>이 시각의 예보가 없어요.</p>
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
                {x.rating
                  ? "낮은 구름 " + Math.round(x.w!.low) + "%"
                  : "예보 없음"}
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
