"""기상청 단기·초단기예보 연결 점검. Python 3 표준 라이브러리만 사용한다."""
import datetime as dt
import getpass
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def check(api, issue, key):
    params = urllib.parse.urlencode(dict(
        serviceKey=key, pageNo=1, numOfRows=1000, dataType="JSON",
        base_date=issue.strftime("%Y%m%d"), base_time=issue.strftime("%H%M"),
        nx=60, ny=127,
    ))
    url = "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/" + api
    try:
        res = urllib.request.build_opener(NoRedirect).open(url + "?" + params, timeout=12)
    except urllib.error.HTTPError as err:
        res = err
    with res:
        result = json.load(res)
        header = result.get("response", {}).get("header", {})
        error = result.get("OpenAPI_ServiceResponse", {}).get("cmmMsgHeader", {})
        code = str(header.get("resultCode") or error.get("returnReasonCode"))
        trace = res.headers.get("x-trace-id", "")
        print(api, issue.strftime("%Y-%m-%d %H:%M KST"), "HTTP", res.status,
              "code", code if re.fullmatch(r"\d{2}", code) else "-",
              "trace", trace if re.fullmatch(r"[a-fA-F0-9-]{8,36}", trace) else "-")
        return code == "00" and bool(result["response"]["body"]["items"]["item"])


def main():
    key = os.getenv("KMA_SERVICE_KEY")
    if not key:
        if not sys.stdin.isatty():
            sys.exit("Set KMA_SERVICE_KEY or run in a terminal.")
        key = getpass.getpass("KMA service key (Decoding): ")
    now = dt.datetime.now(dt.timezone(dt.timedelta(hours=9)))
    print(now.strftime("%Y-%m-%d %H:%M:%S KST"), "nx=60 ny=127")
    short = now - dt.timedelta(minutes=10)
    short -= dt.timedelta(hours=(short.hour - 2) % 3)
    ultra = now - dt.timedelta(minutes=45)
    success = True
    for api, issue in (("getVilageFcst", short.replace(minute=0)),
                       ("getUltraSrtFcst", ultra.replace(minute=30))):
        try:
            if not check(api, issue, key.strip()):
                success = False
        except Exception as exc:
            # 예외 메시지에는 인증키가 포함된 URL이 들어갈 수 있다.
            print(api, type(exc).__name__)
            success = False
    return 0 if success else 1


if __name__ == "__main__":
    sys.exit(main())
