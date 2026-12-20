// 공공데이터포털 단기예보 조회서비스. 발표 직후의 배포 지연을 고려한다.
const minute = 60_000;
const cache = new Map();

export function issue(now, ultra) {
  const kst = Math.floor(now / minute) + 9 * 60;
  const period = ultra ? 60 : 180;
  const offset = ultra ? 30 : 120;
  const latest = kst - (ultra ? 15 : 10);
  const base = Math.floor((latest - offset) / period) * period + offset;
  return new Date(base * minute).toISOString().slice(0, 16).replace(/\D/g, "");
}

const fields = new Set(["TMP", "T1H", "SKY", "PTY", "POP", "PCP", "RN1", "WSD", "REH"]);

export function getRun(hub, key, nx, ny, ultra, now) {
  const base = issue(now, ultra);
  const op = ultra ? "getUltraSrtFcst" : "getVilageFcst";
  const root = hub ? "https://apihub.kma.go.kr/api/typ02/openApi" : "https://apis.data.go.kr/1360000";
  const id = [root, op, nx, ny].join("/");
  const bucket = ultra ? Math.floor((now - 5 * minute) / (10 * minute)) : 0;
  const saved = cache.get(id);
  if (saved?.base === base && saved.bucket === bucket) return saved.task;

  const task = fetchRun(root, op, hub, key, nx, ny, base);
  cache.delete(id);
  if (cache.size >= 128) cache.delete(cache.keys().next().value);
  cache.set(id, { base, bucket, task });
  // 늦게 끝난 이전 요청이 새 발표분을 지우지 않도록 한다.
  const discard = () => {
    if (cache.get(id)?.task === task) cache.delete(id);
  };
  task.then(run => { if (!run.hours) discard(); }, discard);
  return task;
}

async function fetchRun(root, op, hub, key, nx, ny, base) {
  const query = new URLSearchParams({
    [hub ? "authKey" : "serviceKey"]: key, nx, ny, base_date: base.slice(0, 8), base_time: base.slice(8),
    dataType: "JSON", pageNo: "1", numOfRows: "2000",
  });
  const res = await fetch(root + "/VilageFcstInfoService_2.0/" + op + "?" + query,
    { signal: AbortSignal.timeout(8000), redirect: "error" });
  const { response, OpenAPI_ServiceResponse, result } = await res.json();
  if (hub && /^\d{3}$/.test(String(result?.status))) return { code: String(result.status) };
  const code = response?.header?.resultCode ?? OpenAPI_ServiceResponse?.cmmMsgHeader?.returnReasonCode;
  if (!res.ok || code !== "00") {
    // 원문에 요청 주소나 키가 포함될 수 있어 숫자 코드만 전달한다.
    if (typeof code === "string" && /^\d{2}$/.test(code)) return { code };
    throw Error();
  }
  const hours = {};
  for (const item of response.body.items.item) {
    const { fcstDate, fcstTime, category, fcstValue } = item;
    const time = String(fcstDate) + fcstTime;
    if (!fields.has(category) || !/^\d{10}00$/.test(time) || fcstValue == null) continue;
    const value = String(fcstValue).trim();
    if (!value || /^-9{2,}/.test(value)) continue;
    (hours[time] ??= {})[category] = value;
  }
  if (!Object.keys(hours).length) throw Error();
  return { base, hours };
}

export default async function handler(req, res) {
  const send = (status, data) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(data));
  };
  if (req.method !== "GET") return send(405, {});
  const hubKey = process.env.KMA_HUB_AUTH_KEY?.trim();
  const key = hubKey || process.env.KMA_SERVICE_KEY?.trim();
  if (!key) return send(503, { error: "unconfigured" });
  const params = new URL(req.url, "http://localhost").searchParams;
  const nx = Number(params.get("nx")), ny = Number(params.get("ny"));
  if (!Number.isInteger(nx) || nx < 1 || nx > 149 ||
      !Number.isInteger(ny) || ny < 1 || ny > 253) return send(400, {});
  const now = Date.now();
  const flags = params.get("shortOnly") === "1" ? [false] : [false, true];
  const [a, b] = await Promise.all(
    flags.map(flag => getRun(!!hubKey, key, nx, ny, flag, now).catch(() => null)),
  );
  const short = a?.hours ? a : null;
  const ultra = b?.hours ? b : null;
  const codes = { short: a?.code, ultra: b?.code };
  if (!short && !ultra) return send(502, { error: "unavailable", codes });
  send(200, { short, ultra, codes });
}
