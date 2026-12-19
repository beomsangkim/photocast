import { random, Terrain } from "./Terrain";
export { random };
import { SceneArt, sceneFor } from "./Scenes";
import { memo } from "react";
import type { Weather } from "./forecast";

// Reuse silhouettes across slider updates. The horizon sits at y=266.
const buildings = Array.from({ length: 75 }, (_, i) => {
  const x = i * 16,
    h = 8 + random(i) * 52 + Math.sin(i / 4) * 8;
  return <path key={i} d={`M${x} 268v-${h}h4v-3h8v3h4v${h}Z`} />;
});
function City({ lit }: { lit: boolean }) {
  return (
    <g>
      <g fill="#30344e">{buildings}</g>
      {lit && <g fill="url(#windows)">{buildings}</g>}
    </g>
  );
}
function Bridge({ lit }: { lit: boolean }) {
  return (
    <>
      <g transform="translate(0 75) scale(1 .7)" opacity=".78">
        <City lit={lit} />
      </g>
      <g fill="#1b2337">
        <path d="M1200 92L541 250 1200 183Z" />
        <path
          d="M1200 100L541 250"
          stroke={lit ? "#ffdb8d" : "#90919f"}
          strokeWidth="6"
        />
        {Array.from({ length: 13 }, (_, i) => {
          const k = Math.pow(0.8, i),
            x = 541 + 603 * k;
          return (
            <g
              key={i}
              transform={`translate(${x} ${253 - 77 * k}) scale(${k})`}
            >
              <path d="M-35 -4L39 -18 19 23 19 178H-15V23Z" />
              <rect
                x="-15"
                y="24"
                width="6"
                height="155"
                fill={lit ? "#fcc481" : "#615464"}
              />
              <path d="M-25 177H30L38 188H-32Z" />
              <path
                d="M-6-68V-116h-13"
                stroke="#17263a"
                strokeWidth="4"
                fill="none"
              />
              <circle cx="-19" cy="-116" r="4" fill="#ffdda1" />
            </g>
          );
        })}
      </g>
      {lit &&
        Array.from({ length: 128 }, (_, i) => {
          const k = 0.21 + (0.79 * i) / 128;
          return (
            <path
              key={i}
              d={`M${541 + 680 * k} ${251 - 141 * k}q${-241 * k} ${-69 * k} ${-279 * k} ${207 * k}`}
              fill="none"
              stroke={`hsl(${167 + 147 * k} 94% 78%)`}
              strokeWidth={1.4 * k + 0.45}
              opacity=".79"
            />
          );
        })}
    </>
  );
}
function Tower({ lit }: { lit: boolean }) {
  return (
    <>
      <City lit={lit} />
      <path
        fill="#202b43"
        d="M0 306L520 266 702 294Q790 257 900 235T1050 202Q1110 185 1200 217V360H0Z"
      />
      <g transform="translate(1030 202)" fill="#162039">
        <path d="M-6 4L-4 -69H4L6 4Z M-15 -67h30l6 -9v-12h-42v12Z M-10 -89h20v-5H-10Z M-4 -94h8l-3 -57h-2Z" />
        <path
          stroke={lit ? "#ffc072" : "#717587"}
          strokeWidth="4"
          d="M-18 -84H18M-16 -76H16"
        />
        <path stroke="#e37256" strokeWidth="4" d="M0-94v-12m0-8v-10m0-8v-9" />
        <circle cy="-152" r="2" fill="#ff7951" />
      </g>
      <path fill="#0e192d" d="M0 271Q337 257 648 325T1200 290V360H0Z" />
    </>
  );
}
function River() {
  return (
    <g fill="#101d31">
      <path d="M1200 286Q1100 281 930 321L745 360H1200ZM0 270L540 360H0Z" />
      <path d="M1065 322q-4-75 4-101l-37-46 44 37 12-70 3 62 45-56-41 78 5 88Z" />
      <path
        d="M1082 248Q1041 191 982 191M1080 225L1160 191M1069 211L1063 157"
        stroke="#101d31"
        strokeWidth="7"
        fill="none"
      />
      {Array.from({ length: 85 }, (_, i) => {
        const a = i * 2.4,
          r = Math.sqrt(random(i)) * 115;
        return (
          <ellipse
            key={i}
            cx={1085 + Math.cos(a) * r}
            cy={169 + Math.sin(a) * r * 0.48}
            rx={11 + random(i + 3) * 27}
            ry={9 + random(i + 6) * 12}
            fill={i % 3 ? "#152239" : "#1a263a"}
          />
        );
      })}
      <path stroke="#20283c" strokeWidth="3" d="M610 299V193" />
      <path d="M562 300q54 6 89 -2l-15 10h-60Z M609 300l2-95 2 95Z" />
      <path fill="#913f2e" d="M586 206L635 202 637 285 584 286Z" />
      <path
        d="M586 221l49-3M586 238l49-3M586 255l49-3M586 272l49-3M610 206v83"
        stroke="#532f32"
        strokeWidth="2"
      />
      <path d="M912 319v-47h13v45" fill="#28283a" />
      <path
        d="M590 316h40m-42 4h37m-34 6h45m-40 9h33"
        stroke="#683b3c"
        strokeWidth="4"
        opacity=".6"
      />
    </g>
  );
}
function Coast() {
  return (
    <>
      <path
        d="M0 266V236Q104 203 238 235T450 237Q527 216 590 233T712 249Q762 233 798 243Q862 207 901 218Q1001 185 1080 215T1200 229V266Z"
        fill="#61526b"
      />
      <path
        d="M0 230Q150 189 358 249L693 265H0ZM934 265Q1120 203 1200 234V265Z"
        fill="#363950"
      />
      <path
        d="M0 282Q424 272 840 289L733 298 0 303ZM1200 276Q898 282 726 310T0 322V360H1200Z"
        fill="#63485a"
      />
      <path
        d="M1200 281C680 301 975 310 445 357C910 336 700 298 1200 281"
        fill="#ffcb99"
        opacity=".74"
      />
      {Array.from({ length: 56 }, (_, i) => (
        <path
          key={i}
          stroke="#dfa07b"
          opacity=".35"
          d={
            "M" +
            random(i) * 1180 +
            " " +
            (288 + random(i + 43) * 72) +
            "h" +
            random(i + 3) * 85
          }
        />
      ))}
      <path d="M0 281L420 356H0ZM1200 301L940 360H1200Z" fill="#1a2338" />
      {[0, 1, 2, 3, 4].map((i) => (
        <path
          key={i}
          d="M-12 3Q-4 -3 0 3Q4 -5 13 -2"
          transform={`translate(${962 + i * 26} ${139 + Math.sin(i) * 15}) scale(${0.55 + random(i) * 0.6})`}
          stroke="#31364c"
          fill="none"
          strokeWidth="2"
        />
      ))}
    </>
  );
}
export const Landscape = memo(function Landscape({
  scene,
  lit,
}: {
  scene: string;
  lit: boolean;
}) {
  return (
    <>
      {scene === "남산공원" ? (
        <Tower lit={lit} />
      ) : scene === "반포한강공원" ? (
        <Bridge lit={lit} />
      ) : scene === "동막해변" ? (
        <Coast />
      ) : scene === "두물머리" ? (
        <River />
      ) : (
        <SceneArt scene={scene} lit={lit} />
      )}
    </>
  );
});

export function Clouds({
  w,
  night,
  seed,
}: {
  w: Pick<Weather, "low" | "mid" | "high">;
  night: boolean;
  seed: number;
}) {
  return (
    <g>
      <defs>
        <linearGradient id="cloud" x2="0" y2="1">
          <stop stopColor={night ? "#152037" : "#586581"} />
          <stop offset="1" stopColor={night ? "#494a68" : "#ffdbbc"} />
        </linearGradient>
      </defs>
      {[w.high, w.mid, w.low].map((amount, k) => (
        <g key={k} opacity={Math.min(1, amount / 65)}>
          {Array.from({ length: 14 }, (_, i) => {
            const n = i + seed + k * 15;
            return (
              <path
                key={i}
                fill={k === 0 && !night ? "#fff4dd" : "url(#cloud)"}
                opacity={0.21 + k * 0.18}
                transform={`translate(${random(n) * 1450 - 125} ${48 + 62 * k + random(n + 6) * 60}) scale(${((0.45 + random(n + 9)) * amount) / 60} ${(0.18 + k * 0.42) * (0.4 + amount / 100)})`}
                d="M-197 0q23-6 76-7 16-12 47-9 33-28 81-11 16-3 40 9 38-1 58 9Q148-9 191 0Q-6 9-197 0"
              />
            );
          })}
        </g>
      ))}
    </g>
  );
}
export function Rain({ w }: { w: Weather }) {
  return (
    <g stroke="#deecff" opacity=".42">
      {Array.from(
        { length: Math.min(630, Math.round(100 + 160 * w.rain)) },
        (_, i) => {
          const x = random(i) * 1250,
            y = random(i + 5) * 370,
            len = 6 + random(i + 2) * 19;
          return (
            <line
              key={i}
              x1={x}
              y1={y}
              x2={x - len * w.wind * 0.09}
              y2={y + len}
              strokeWidth={0.4 + random(i)}
            />
          );
        },
      )}
    </g>
  );
}
export function WindowPattern() {
  return (
    <defs>
      <linearGradient id="evening" x2="0" y2="1">
        <stop stopColor="#514e80" />
        <stop offset=".47" stopColor="#ef9177" />
        <stop offset=".74" stopColor="#ffda93" />
      </linearGradient>
      <linearGradient id="previewLake" x2="0" y2="1">
        <stop stopColor="#ffcf91" />
        <stop offset="1" stopColor="#946480" />
      </linearGradient>
      <radialGradient id="sunAura">
        <stop stopColor="#fffca2" />
        <stop offset="1" stopColor="#ff9b45" stopOpacity="0" />
      </radialGradient>
      <pattern
        id="windows"
        width="16"
        height="13"
        patternUnits="userSpaceOnUse"
      >
        <path stroke="#fed292" strokeWidth="2" d="M2 2h3m4 0h2M6 9h3" />
      </pattern>
    </defs>
  );
}
export function Preview({ scene }: { scene: string }) {
  const { type } = sceneFor({ name: scene, lat: 0, lon: 0 });
  return (
    <svg viewBox="320 0 880 360" aria-hidden="true">
      <rect width="1200" height="360" fill="url(#evening)" />
      <ellipse cx="800" cy="211" rx="320" ry="180" fill="url(#sunAura)" />
      <Clouds
        night={false}
        seed={scene.charCodeAt(0)}
        w={{ high: 52, mid: 22, low: 8 }}
      />
      <circle cx="800" cy="210" r="22" fill="#fff8cc" />
      <Terrain scene={scene} type={type} preview />
      <Landscape scene={scene} lit={true} />
    </svg>
  );
}
