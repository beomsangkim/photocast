import { memo } from "react";
export const random = (n: number) => Math.abs(Math.sin(n * 381.3) * 4321) % 1;
const series = (n: number, fn: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => fn(i)).join("");
const r = Math.round;
function ridge(
  seed: number,
  base: number,
  height: number,
  center: number,
  phase: number,
) {
  return (
    "M0 360" +
    series(601, (i) => {
      const x = i * 2;
      const texture =
        Math.sin(x / 36 + phase) * 0.11 +
        Math.sin(x / 11 + phase) * 0.038 +
        random(i + seed) * 0.035;
      const profile = (1 + Math.sin(x / 133 + phase)) * 0.58 + texture;
      return (
        "L" +
        x +
        " " +
        r(
          base -
            height * profile * (0.21 + Math.min(1, Math.abs(x - center) / 350)),
        )
      );
    }) +
    "V360Z"
  );
}
const ripples = series(
  400,
  (i) =>
    "M" +
    r(random(i) * 1200) +
    " " +
    r(267 + random(i + 3) * 92) +
    "h" +
    r(random(i + 7) * 48),
);
const reflection = series(
  96,
  (i) =>
    "M" +
    r(798 + (random(i) - 0.56) * (21 + i * 1.68)) +
    " " +
    (266 + i) +
    "h" +
    r(random(i + 2) * 32),
);
export const Terrain = memo(function Terrain({
  scene,
  type,
  wind = 3,
  light = 1,
  preview = false,
}: {
  scene: string;
  type: string;
  wind?: number;
  light?: number;
  preview?: boolean;
}) {
  const seed = scene.charCodeAt(0) % 19;
  const height =
    scene === "강" || scene === "두물머리"
      ? 100
      : scene === "산"
        ? 155
        : scene === "호수"
          ? 62
          : scene === "숲"
            ? 76
            : type === "들판"
              ? 34
              : 40;
  return (
    <>
      {type !== "바다" &&
        [0, 1, 2, 3].map((i) => (
          <path
            key={i}
            d={ridge(
              seed,
              226 + 13 * i,
              height * (0.45 + 0.2 * i),
              scene === "산" ? 932 : 800,
              seed * 0.58 + 1.39 * i,
            )}
            fill={["#94677b", "#73506a", "#454562", "#222f4a"][i]}
            opacity={0.48 + i * 0.16}
          />
        ))}
      {["바다", "강", "호수"].includes(type) && (
        <>
          <rect
            y="266"
            width="1200"
            height="94"
            fill={preview ? "url(#previewLake)" : "url(#water)"}
          />
          <path
            d={ripples}
            stroke="#ffe8de"
            opacity={0.06 + Math.min(0.22, wind * 0.036)}
          />
          <path
            d={reflection}
            stroke="#fff8be"
            strokeWidth="1.35"
            opacity={light * 0.65}
          />
        </>
      )}
    </>
  );
});
function spruce(x: number, y: number, h: number) {
  return (
    "M" +
    x +
    " " +
    y +
    series(
      16,
      (i) =>
        "L" +
        r(x - h * (0.11 - 0.006 * i) * (i % 2 ? 1 : 1.8)) +
        " " +
        r(y - (h * i) / 16),
    ) +
    "L" +
    x +
    " " +
    (y - h) +
    series(16, (j) => {
      const i = 15 - j;
      return (
        "L" +
        r(x + h * (0.11 - 0.006 * i) * (i % 2 ? 1 : 1.8)) +
        " " +
        r(y - (h * i) / 16)
      );
    }) +
    "Z"
  );
}
const shoreline =
  "M0 237Q318 247 525 278L663 282Q450 313 699 333L836 360H0Z M1200 220Q1015 278 876 297Q1099 285 1200 306Z";
const forest = Array.from({ length: 4 }, (_, k) =>
  series(65, (i) => {
    const x = r(random(i + 47 * k) * 1250);
    const scale = Math.min(1, Math.abs(x - 800) / 330);
    const h = r(32 + scale * (68 + k * 94) * (0.4 + random(i + 104)));
    return spruce(x, 362, h);
  }),
);
export function Basic({ scene, lit }: { scene: string; lit: boolean }) {
  switch (scene) {
    case "강":
      return (
        <>
          <path d={shoreline} fill="#18253e" />
          <path
            fill="#37415a"
            d="M0 217Q240 271 632 281L340 294H0M1200 261L1100 268 919 292 1200 279Z"
          />
          <path
            fill="#101c30"
            d="M0 258L553 360H0M1200 298L1023 326 771 360H1200Z"
          />
          <path
            d={series(
              45,
              (i) =>
                "M" +
                r(910 + random(i) * 300) +
                " " +
                r(343 + random(i + 3) * 31) +
                "l" +
                r(15 * random(i)) +
                " -" +
                r(20 + random(i + 4) * 47),
            )}
            stroke="#11192e"
            strokeWidth="2"
          />
        </>
      );
    case "바다":
      return (
        <>
          <path
            fill="#3f435f"
            d="M0 266V174Q140 165 233 220L305 214 362 254 513 266Z"
          />
          <path
            fill="#293449"
            d="M0 189L190 229 272 273 0 312ZM1200 173L1139 213 1105 252 1053 271 1200 284Z"
          />
          {[0, 1, 2].map((i) => (
            <path
              key={i}
              fill="none"
              stroke="#fff4e4"
              strokeWidth={i + 1}
              opacity=".63"
              d={
                "M0 " +
                (285 + i * 32) +
                series(
                  121,
                  (j) =>
                    "L" +
                    j * 10 +
                    " " +
                    r(
                      282 +
                        i * 32 +
                        Math.sin(j / 13 + i) * 8 +
                        random(j) * i * 2,
                    ),
                )
              }
            />
          ))}
          <path
            fill="#192336"
            d="M0 360V287L121 273 180 307 306 323 365 360ZM1200 360V260L1140 271 1124 304 1082 297 1059 322 967 337 938 360Z"
          />
          <g transform="translate(1153 216)" fill="#202239">
            <path d="M-13 0L-8-67H8L13 0ZM-13-67V-72H13V-67ZM-10-88L0-99 10-88Z" />
            <rect x="-7" y="-88" width="14" height="16" fill="#ffe8a5" />
          </g>
          <path
            d="M605 127q8-2 16 6 5-10 16-11m23-20q5-2 12 5 6-8 13-7m-124 12q7-1 12 4 8-8 15-6"
            stroke="#332741"
            strokeWidth="2"
            fill="none"
          />
        </>
      );
    case "산":
      return (
        <>
          {[0, 1, 2, 3, 4].map((i) => (
            <path
              key={i}
              fill={["#65546a", "#4b4764", "#393d56", "#23304a", "#131e34"][i]}
              d={ridge(i, 281 + i * 23, 98 + i * 8, 736 + i * 27, i * 2.3)}
            />
          ))}
          <path
            d={series(95, (i) =>
              spruce(
                i * 14,
                r(356 + 9 * Math.sin(i / 5)),
                r(12 + random(i) * 38),
              ),
            )}
            fill="#121c30"
          />
        </>
      );
    case "숲":
      return (
        <>
          <rect y="255" width="1200" height="110" fill="#896e63" />
          <path fill="#fbc598" d="M805 258L582 360H921Z" />
          {forest.map((d, k) => (
            <path
              key={k}
              d={d}
              fill={["#695464", "#454057", "#222f40", "#111e2b"][k]}
              opacity={0.63 + k * 0.11}
            />
          ))}
          <path
            d="M805 288C840 304 731 311 841 360H720C664 313 820 310 805 288"
            fill="#d59960"
            opacity=".82"
          />
          <path
            d={series(
              140,
              (i) =>
                "M" +
                r(524 + random(i) * 512) +
                " " +
                r(101 + random(i + 4) * 245) +
                "h1",
            )}
            stroke="#ffd696"
            strokeWidth="2"
            opacity=".54"
          />
        </>
      );
    case "호수":
      return (
        <>
          <g fill="#242c43">
            <path d="M932 269Q965 254 1013 255L1114 269Z" />
            <path
              d={series(16, (i) =>
                spruce(964 + i * 6, 264, r(14 + random(i) * 55)),
              )}
            />
            <path
              opacity=".45"
              transform="translate(0 532) scale(1 -1)"
              d={series(16, (i) =>
                spruce(964 + i * 6, 264, r(14 + random(i) * 55)),
              )}
            />
          </g>
          <path d="M554 360L676 293H746L735 360Z" fill="#372938" />
          <path
            d={series(
              10,
              (i) =>
                "M" +
                (676 - i * i * 1.46) +
                " " +
                (294 + i * i * 0.79) +
                "H" +
                (746 - i * i * 0.13),
            )}
            stroke="#916764"
            strokeWidth="2"
          />
          <path
            d="M677 306V278M747 306V278M618 348V298M748 348V298"
            stroke="#181b30"
            strokeWidth="8"
          />
          <path fill="#151f32" d="M1200 284L1124 307 854 360H1200Z" />
        </>
      );
    case "들판":
      return (
        <>
          <path
            fill="#b07643"
            d="M0 215Q491 204 788 266Q1078 225 1200 230V360H0Z"
          />
          <path fill="#784933" d="M0 259Q910 333 1200 234V360H0Z" />
          <path
            fill="#ebaf68"
            d="M775 260C1080 275 467 291 806 360H611C399 290 1031 277 775 260"
          />
          <path
            fill="#332a34"
            d="M951 259L963 191 984 191 994 259ZM939 193L973 165 1005 193Z"
          />
          <g transform="translate(973 194) rotate(29)" fill="#302533">
            {[0, 90, 180, 270].map((a) => (
              <path
                key={a}
                transform={"rotate(" + a + ")"}
                d="M-1 0V-67H10V-20H2V0Z"
              />
            ))}
          </g>
          {[0, 1, 2].map((k) => (
            <path
              key={k}
              d={series(240, (i) => {
                const x = r(random(i + k * 65) * 1200);
                return x < 832 && x > 560
                  ? ""
                  : "M" +
                      x +
                      " 365l" +
                      r(12 + 8 * Math.cos(i)) +
                      " -" +
                      r(15 + random(i + 49) * 65);
              })}
              stroke={["#e69c46", "#ad673d", "#442634"][k]}
              strokeWidth="3"
            />
          ))}
        </>
      );
    case "도시":
      return (
        <>
          {[0, 1, 2].map((k) => (
            <g key={k}>
              {Array.from({ length: 36 }, (_, i) => {
                const x = i * 36 - 10 * k,
                  h = r(
                    30 +
                      random(i + 29 * k) * 85 +
                      (k * 37 * Math.abs(x - 800)) / 400,
                  );
                const d = "M" + x + " 360v-" + h + "h5v-7h20v7h10V360Z";
                return (
                  <g key={i}>
                    <path d={d} fill={["#776078", "#403e59", "#182639"][k]} />
                    {lit && (
                      <path
                        d={d}
                        fill="url(#windows)"
                        opacity={0.4 + random(i) * 0.6}
                      />
                    )}
                  </g>
                );
              })}
            </g>
          ))}
          <path fill="#111a2a" d="M0 360V302Q700 374 1200 279V360Z" />
          <path
            d="M20 351Q821 384 1200 304M550 360Q848 373 1200 314"
            fill="none"
            stroke={lit ? "#ff9658" : "#65728a"}
            strokeWidth="3"
          />
        </>
      );
  }
}
