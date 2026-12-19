import { Terrain } from "./Terrain";
import { sceneFor } from "./Scenes";
import { useMemo } from "react";
import { Body } from "astronomy-engine";
import { Landscape, WindowPattern, Clouds, Rain, random } from "./Landscape";
import { sky, dir, type Place, type Weather } from "./forecast";
type Pos = { az: number; alt: number };
const rad = Math.PI / 180;
export function MoonDisk({
  sun,
  moon,
  f,
  size = 60,
}: {
  sun: Pos;
  moon: Pos;
  f: number;
  size?: number;
}) {
  const da = (sun.az - moon.az) * rad;
  const angle =
    Math.atan2(
      Math.sin(moon.alt * rad) * Math.cos(da) -
        Math.cos(moon.alt * rad) * Math.tan(sun.alt * rad),
      Math.sin(da),
    ) / rad;
  return (
    <svg
      width={size}
      height={size}
      viewBox="-31 -31 62 62"
      aria-label={"달의 밝은 부분 " + Math.round(f * 100) + "%"}
    >
      <circle r="30" fill="#48526b" />
      <path
        transform={"rotate(" + angle + ")"}
        d={
          "M0 -30 A30 30 0 0 1 0 30 A" +
          Math.abs(1 - 2 * f) * 30 +
          " 30 0 0 " +
          (f > 0.5 ? 1 : 0) +
          " 0 -30"
        }
        fill="#fff4d8"
      />
      {[
        [10, 10, 7],
        [-8, -12, 10],
        [14, -15, 4],
        [-12, 18, 5],
        [-19, 5, 3],
        [3, -3, 5],
      ].map(([x, y, r]) => (
        <circle key={x} cx={x} cy={y} r={r} fill="#192640" opacity=".12" />
      ))}
    </svg>
  );
}
export function Sky({
  place,
  w,
  astro,
  time,
  lunar,
}: {
  place: Place;
  w?: Weather;
  astro: ReturnType<typeof sky>;
  time: number;
  lunar: boolean;
}) {
  const sun = astro.pos(time, Body.Sun),
    moon = astro.pos(time, Body.Moon),
    target = lunar ? moon : sun;
  const night = sun.alt < -6,
    day = sun.alt > 15;
  const { scene, type } = sceneFor(place);
  const seed = Math.round((place.lat + place.lon) * 100);
  const rain = w?.rain ?? 0;
  const cover = w
    ? Math.min(
        0.95,
        w.low * 0.007 + w.mid * 0.001 + w.high * 0.0006 + (rain > 0 ? 0.24 : 0),
      )
    : 0;
  const colors = night
    ? ["#111935", "#303962", "#8b80a1"]
    : day
      ? ["#316894", "#8ec2d5", "#ffeac0"]
      : ["#545581", "#ed8f75", "#ffdb94"];
  const y = (alt: number) => 257 - 218 * Math.sin(alt * rad),
    cy = y(target.alt);
  const points = useMemo(
    () =>
      Array.from({ length: 145 }, (_, i) =>
        astro.pos(i * 10, lunar ? Body.Moon : Body.Sun),
      ),
    [astro, lunar],
  ).map((o) => ({
    x: 800 + (((o.az - target.az + 540) % 360) - 180) * 7,
    y: y(o.alt),
    alt: o.alt,
  }));
  return (
    <div className="scene">
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 1200 360"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <WindowPattern />
        <defs>
          <linearGradient id="sky" x2="0" y2="1">
            {colors.map((c, i) => (
              <stop key={i} offset={i / 2} stopColor={c} />
            ))}
          </linearGradient>
          <radialGradient id="glow">
            <stop stopColor="#fff9c4" />
            <stop offset=".33" stopColor="#ffb348" stopOpacity=".6" />
            <stop offset="1" stopColor="#ff9f64" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="water" x2="0" y2="1">
            <stop stopColor={colors[2]} />
            <stop offset="1" stopColor={night ? "#152038" : "#936478"} />
          </linearGradient>
        </defs>
        <rect width="1200" height="266" fill="url(#sky)" />
        {!night && !lunar && (
          <ellipse
            opacity={1 - cover}
            cx="800"
            cy={cy}
            rx="390"
            ry="200"
            fill="url(#glow)"
          />
        )}
        {night && (
          <g opacity={1 - cover}>
            {Array.from({ length: 100 }, (_, i) => (
              <circle
                key={i}
                cx={random(i) * 1200}
                cy={random(i + 8) * 220}
                r={random(i + 3) * 1.3}
                fill="white"
              />
            ))}
          </g>
        )}
        {w && <Clouds w={w} night={night} seed={seed} />}
        <Terrain
          scene={scene}
          type={type}
          wind={w?.wind}
          light={target.alt >= 0 ? 1 - cover : 0}
        />
        <Landscape scene={scene} lit={sun.alt < 6} />
        {night && (
          <rect width="1200" height="360" fill="#0b1737" opacity=".34" />
        )}
        <rect
          width="1200"
          height="360"
          fill={night ? "#172642" : "#53647a"}
          opacity={cover * 0.76}
        />
        {w && rain > 0 && <Rain w={w} />}
        <path
          d={points
            .map(
              ({ x, y, alt }, i) =>
                (i &&
                alt >= 0 &&
                points[i - 1].alt >= 0 &&
                Math.abs(x - points[i - 1].x) < 100
                  ? "L"
                  : "M") +
                x +
                " " +
                y,
            )
            .join(" ")}
          stroke="white"
          strokeDasharray="5 6"
          opacity=".8"
          fill="none"
          strokeWidth="1.6"
        />
      </svg>
      <div
        className={cy < 85 ? "orb high" : "orb"}
        style={{ top: Math.min(257, cy) / 3.6 + "%" }}
      >
        {target.alt >= 0 &&
          (lunar ? (
            <MoonDisk sun={sun} moon={moon} f={astro.phase(time).f} size={40} />
          ) : (
            <i style={{ opacity: 1 - cover * 0.78 }} />
          ))}
        <span>
          {target.alt < 0
            ? "지평선 아래"
            : dir(target.az) +
              "쪽 " +
              (Math.round(target.az) % 360) +
              "° · 높이 " +
              Math.round(target.alt) +
              "°"}
        </span>
      </div>
    </div>
  );
}
