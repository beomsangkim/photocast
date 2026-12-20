import { Basic, random } from "./Terrain";
import type { Place } from "./forecast";
export const types = [
  "강",
  "바다",
  "산",
  "도시",
  "호수",
  "숲",
  "들판",
] as const;
export const spots = [
  ["두물머리", "양평", "강", 37.526, 127.311],
  ["반포한강공원", "서울", "강", 37.51, 126.996],
  ["동막해변", "강화", "바다", 37.593, 126.459],
  ["남산공원", "서울", "도시", 37.551, 126.988],
  ["광안리해변", "부산", "바다", 35.153, 129.119],
  ["성산일출봉", "제주", "바다", 33.459, 126.942],
  ["호미곶", "포항", "바다", 36.076, 129.568],
  ["울산바위", "설악산", "산", 38.212, 128.47],
  ["한라산", "제주", "산", 33.362, 126.53],
  ["대관령 양떼목장", "평창", "들판", 37.687, 128.754],
  ["순천만습지", "순천", "들판", 34.884, 127.51],
  ["동궁과 월지", "경주", "호수", 35.835, 129.227],
  ["석촌호수", "서울", "호수", 37.509, 127.101],
  ["전주한옥마을", "전주", "도시", 35.815, 127.153],
  ["메타세쿼이아길", "담양", "숲", 35.323, 127.01],
].map(([name, region, type, lat, lon]) => ({
  name: String(name),
  region: String(region),
  type: String(type),
  lat: +lat,
  lon: +lon,
}));
export function sceneFor(p: Place) {
  const scene = p.scene ?? p.name;
  const type = spots.find((s) => s.name === scene)?.type ?? scene;
  return { scene, type };
}
const ink = "#14243a",
  far = "#42516a";
const row = (n: number, draw: (i: number) => React.ReactNode) =>
  Array.from({ length: n }, (_, i) => <g key={i}>{draw(i)}</g>);
const bank = (
  <path
    fill={ink}
    d="M0 253Q349 229 630 328L515 360H0M1200 263Q1030 284 880 360H1200Z"
  />
);
function Pines({ count = 54 }) {
  return (
    <g fill={ink}>
      {row(count, (i) => (
        <path
          transform={`translate(${(i * 1200) / (count - 1)} 361) scale(${0.35 + Math.cos(i * 0.61) ** 2 * 0.35 + Math.abs(i / count - 0.62) * 1.45})`}
          d="M0 -125l-16 44 9-4-18 40 13-5-20 50H32L13-50 25-45 7-85 16-81Z"
        />
      ))}
    </g>
  );
}
function Hut({
  x,
  y,
  s,
  lit,
}: {
  x: number;
  y: number;
  s: number;
  lit: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill={ink}>
      <rect x="-95" y="-9" width="190" height="11" />
      <path d="M-82-10V-60H82V-10Z" fill={lit ? "#ffb357" : "#946350"} />
      {row(7, (i) => (
        <path d={`M${i * 26 - 78} -9v-52`} stroke={ink} strokeWidth="7" />
      ))}
      <path d="M-85-22H85M-85-47H85" stroke={ink} strokeWidth="4" />
      <path d="M-116-72Q-91-59-61-94L-63-101Q0-91 63-101L61-94Q92-59 116-72L106-57H-106Z" />
      <path
        d="M-101-64Q0-56 101-64"
        stroke="#69708a"
        fill="none"
        strokeWidth="3"
      />
    </g>
  );
}
function Reeds() {
  return (
    <g stroke="#342b36" strokeWidth="2">
      {row(110, (i) => {
        const x = (i * 151) % 1200,
          h = 18 + Math.sin(i * 13) * 15 + Math.abs(x - 730) / 13;
        return (
          <g transform={`translate(${x} 360) rotate(${12 + 10 * Math.sin(i)})`}>
            <path d={`M0 0v-${h}`} />
            <ellipse cy={-h} rx="2" ry="10" fill="#b58451" />
          </g>
        );
      })}
    </g>
  );
}
export function SceneArt({ scene, lit }: { scene: string; lit: boolean }) {
  switch (scene) {
    case "광안리해변":
      return (
        <g fill={ink}>
          <path
            d="M0 266H1200V244L1140 216 1090 226 1050 215 970 242 900 257H0"
            fill={far}
          />
          {row(28, (i) => (
            <rect
              x={i * 46}
              y={236 - random(i) * 36}
              width="26"
              height="36"
              fill="#66536a"
              opacity=".68"
            />
          ))}
          {row(2, (i) => (
            <g transform={`translate(${i * 490 + 560} 0)`}>
              <path d="M-15 276V139H-8V276M8 276V139H15V276M-9 157L9 170V178L-9 165ZM9 157L-9 170V178L9 165ZM-9 201H9V209H-9" />
              <circle cy="137" cx="-12" r="2.5" fill="#f08b73" />
            </g>
          ))}
          <path d="M0 245H1200V254H0Z" />
          <path
            d="M0 252Q378 254 548 140Q805 319 1062 140Q1115 212 1200 228"
            fill="none"
            stroke={lit ? "#ffdbbc" : ink}
            strokeWidth="3"
          />
          {row(39, (i) => {
            const t = (i + 1) / 40;
            return (
              <path
                stroke={lit ? "#ffd7ab" : ink}
                d={`M${548 + 514 * t} 245V${140 + 358 * t * (1 - t)}`}
              />
            );
          })}
          <path
            stroke={lit ? "#96dfff" : "#a69991"}
            strokeWidth="3"
            d="M0 249H1200"
          />
          {lit &&
            row(42, (i) => (
              <ellipse
                cx={i * 30}
                cy="293"
                rx="2"
                ry={12 + Math.cos(i * 3) * 11}
                fill="#a5e6ff"
                opacity=".42"
              />
            ))}
        </g>
      );
    case "성산일출봉":
      return (
        <>
          <path
            fill="#495647"
            d="M456 266L697 253 825 220 862 171 884 153 907 154 926 149 949 153 980 157 992 149 1031 153 1067 157 1082 166 1108 192 1120 249 1181 266Z"
          />
          {row(17, (i) => (
            <path
              fill="#23364b"
              d={`M${869 + 14 * i} ${177 + 22 * random(i) - 15 * Math.sin(i * 0.19)}l-14 63 21-23Z`}
            />
          ))}
          <path fill="#223944" d="M0 360V283Q411 184 749 294L1200 342V360Z" />
          {row(120, (i) => (
            <circle
              cx={(i * 41) % 1200}
              cy={350 - 36 * Math.cos(i)}
              r={2 + (i % 4)}
              fill="#ffce57"
            />
          ))}
        </>
      );
    case "호미곶":
      return (
        <g fill={ink}>
          <path d="M919 279L924 246Q889 213 877 166Q871 151 887 144L897 150 899 162 887 160 905 184 897 134Q898 111 917 122L934 176 930 115Q930 93 952 107L959 168 965 132Q967 110 986 121L991 141 984 182 1001 169 992 155Q995 143 1004 153L1019 177 1003 219 978 248 980 279Z" />
          <path
            fill="#687b70"
            d="M915 205L945 221 942 247 967 224 980 201 971 212 953 193 958 211Z"
          />
          <ellipse cx="956" cy="281" rx="55" ry="5" />
          {row(12, (i) => (
            <ellipse
              cx="955"
              cy={288 + i * 5}
              rx={44 - i * 2}
              ry="2"
              opacity=".36"
            />
          ))}
        </g>
      );
    case "울산바위":
      return (
        <>
          <path
            fill="#29364c"
            d="M0 360V238L543 166 753 288 1034 188 1200 208V360Z"
          />
          {row(14, (i) => (
            <g
              transform={`translate(${758 + 32 * i} ${224 - 10 * i - 36 * random(i)})`}
            >
              <path
                fill={i % 2 ? "#9c8990" : "#877788"}
                d="M-58 239L-20 58 -8 16Q4-7 22 0L35 24 51 239Z"
              />
              <path
                fill="#46425a"
                d="M-8 18L2 9 -9 90 24 10 42 76 6 150H-38Z"
              />
            </g>
          ))}
          <path d="M0 210Q611 387 1030 216L1200 167V360H0Z" fill="#283942" />
          <Pines />
        </>
      );
    case "한라산":
      return (
        <>
          <path
            fill="#49534d"
            d="M0 264L445 221 611 187 721 127 778 141 924 111 1043 156 1200 151V360H0Z"
          />
          <path
            fill="#373849"
            d="M433 241L711 157 818 181 911 142 1050 191 918 240Z"
          />
          <path fill="#84818c" d="M777 221Q866 189 1010 212L966 229 826 234Z" />
          <path fill="#273b3b" d="M0 195Q510 305 928 244L1200 168V360H0Z" />
          <path d="M837 248L583 360H856Z" fill="#a37855" />
          {row(12, (i) => (
            <path
              d={`M${837 - 1.85 * i * i} ${248 + i * i * 0.82}h${2 * i * i}`}
              stroke="#312c39"
              strokeWidth="3"
            />
          ))}
          {row(2, (j) => (
            <g stroke="#171f30" strokeWidth="5">
              {row(6, (i) => (
                <path
                  d={`M${834 + (j ? 1 : -10) * i * i} ${250 + i * i * 4.5}v-${16 + i * 9}`}
                />
              ))}
              <path d={j ? "M834 235L860 300" : "M834 235L584 300"} />
            </g>
          ))}
        </>
      );
    case "대관령 양떼목장":
      return (
        <>
          <path fill="#687355" d="M0 270Q550 391 1200 192V360H0Z" />
          <path fill="#32463d" d="M889 253v-32h188v24Z" />
          <path fill="#899fab" d="M873 224l23-23h173l23 20Z" />
          <path
            stroke="#e1c898"
            strokeWidth="8"
            strokeDasharray="19 12"
            d="M896 232h173"
          />
          <path fill="#54663a" d="M430 295Q828 265 1200 219V360H430Z" />
          <path
            d="M1200 272Q1044 257 908 276M1200 285Q1044 264 908 278"
            fill="none"
            stroke="#372c2f"
            strokeWidth="3"
          />
          {row(10, (i) => (
            <path
              d={`M${930 + i * 30} 259v36`}
              stroke="#41343a"
              strokeWidth="4"
            />
          ))}
          <path fill="#384939" d="M0 252Q324 170 848 306L1200 282V360H0Z" />
          {row(9, (i) => (
            <g
              transform={`translate(${510 + i * 47} ${287 + 25 * Math.cos(i * 3)})`}
            >
              <path stroke={ink} strokeWidth="3" d="M-6 3v10M5 3v10" />
              <ellipse rx="14" ry="9" fill="#ffedcd" />
              <circle cx="12" r="6" fill={ink} />
            </g>
          ))}
        </>
      );
    case "순천만습지":
      return (
        <>
          <path fill="#92634c" d="M0 222Q681 246 1200 226V360H0Z" />
          <path
            fill="#ffcf93"
            opacity={lit ? 0.6 : 0.85}
            d="M1060 230C835 251 321 270 1088 360H700C222 254 841 257 1060 230"
          />
          {row(12, (i) => (
            <ellipse
              cx={870 + i * 29}
              cy={285 + 20 * Math.sin(i)}
              rx={34 + random(i) * 20}
              ry="11"
              fill="#666334"
            />
          ))}
          <g transform="translate(0 195) scale(1 .46)">
            <Reeds />
          </g>
        </>
      );
    case "동궁과 월지":
      return (
        <>
          <g transform="translate(0 531) scale(1 -1)" opacity=".37">
            <Hut x={980} y={267} s={1.34} lit={lit} />
            <Hut x={530} y={267} s={0.53} lit={lit} />
          </g>
          <path d="M420 258H1200V278H420Z" fill={lit ? "#d18e49" : "#806152"} />
          <path
            stroke="#ffe391"
            strokeWidth="6"
            strokeDasharray="3 26"
            d="M420 274H1200"
          />
          <Hut x={980} y={259} s={1.34} lit={lit} />
          <Hut x={530} y={267} s={0.53} lit={lit} />
          <path
            d="M0 286L635 298 0 331ZM1200 310L1127 354 1200 360Z"
            fill={ink}
          />
        </>
      );
    case "석촌호수":
      return (
        <>
          {row(52, (i) => (
            <rect
              x={i * 24}
              y={240 - 63 * random(i)}
              width="23"
              height="89"
              fill="#3f4056"
            />
          ))}
          <path fill="#1f2f45" d="M0 240Q550 245 817 285T1200 232V360H0Z" />
          <path
            fill="#875f78"
            d="M566 360Q462 247 860 276L871 300Q590 296 686 360Z"
          />
          <path
            fill="#2e4057"
            d="M926 266Q926 131 963 57L971 54 981 54Q1008 156 1013 266Z"
          />
          <path fill="#75879c" d="M963 57L971 54 956 266H929Z" />
          {row(30, (i) => (
            <path
              d={`M${961 - i * 0.93} ${69 + 6 * i}h${20 + 1.82 * i}`}
              stroke={lit ? "#ffc584" : "#526982"}
              opacity=".72"
            />
          ))}
          <path fill={ink} d="M0 231L700 266H0M1200 216L817 266H1200Z" />
          {row(90, (i) => (
            <circle
              cx={1160 + 100 * Math.cos(i)}
              cy={289 + 46 * Math.sin(i * 2)}
              r={14 + (i % 13)}
              fill={i % 2 ? "#bc7897" : "#e9b1b2"}
            />
          ))}
          {bank}
        </>
      );
    case "전주한옥마을":
      return (
        <>
          <path d="M430 204Q762 160 1200 224V360H430Z" fill="#516045" />
          <rect y="255" width="1200" height="120" fill={ink} />
          {row(4, (i) => (
            <g opacity={0.61 + i * 0.13}>
              {row(8, (j) => (
                <Hut
                  x={j * 190 + (i % 2) * 92 + random(i + j) * 46}
                  y={223 + i * 54 + random(2 * j + i) * 50}
                  s={0.59 + i * 0.14 + random(i + 5 * j) * 0.29}
                  lit={lit && j % 3 === 0}
                />
              ))}
            </g>
          ))}
        </>
      );
    case "메타세쿼이아길":
      return (
        <>
          <rect y="252" width="1200" height="120" fill="#61463d" />
          <path d="M790 250L494 360H1126L810 250Z" fill="#a79575" />
          {row(2, (j) => (
            <g transform={j ? "translate(1600) scale(-1 1)" : undefined}>
              {row(12, (i) => (
                <g
                  transform={`translate(${750 - i * i * 4} ${265 + i * i * 0.74}) scale(${0.25 + i * 0.11})`}
                >
                  <path fill={ink} d="M-16 0L-6-240 8-240 15 0Z" />
                  {row(6, (k) => (
                    <ellipse
                      cx={Math.sin(k) * 38}
                      cy={-287 + k * 24}
                      rx={34 + random(k + i) * 32}
                      ry="65"
                      fill={["#223b32", "#365334", "#688044"][(i + k) % 3]}
                    />
                  ))}
                </g>
              ))}
            </g>
          ))}
        </>
      );
    default:
      return <Basic scene={scene} lit={lit} />;
  }
}
