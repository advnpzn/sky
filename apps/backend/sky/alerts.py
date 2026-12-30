"""Optional, separate receiver-owner process. Credentials come only from its environment."""

import json
import os
import time
import urllib.request
from urllib.parse import urlsplit

from .db import ROOT, connect


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def deliver(url, event):
    request = urllib.request.Request(
        url,
        data=json.dumps(event).encode(),
        headers={"Content-Type": "application/json", "Idempotency-Key": event["id"]},
    )
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=5) as result:
        return 200 <= result.status < 300


def scan(db, watch, seen, now, cooldown):
    events = []
    for sid, code, flight, reg, last in db.execute(
        """SELECT s.id,s.hex,s.flight,a.reg,s.last
        FROM sessions s JOIN aircraft a USING(hex) WHERE s.last>=? ORDER BY s.last DESC""",
        (now - 10,),
    ):
        if not any(v and v.upper() in watch for v in (code, reg, flight)):
            continue
        prev = seen.get(code)
        if not prev or (last - prev[0] > 60 and now - prev[1] >= cooldown):
            events.append(
                {
                    "id": f"sky-{sid}-{last}",
                    "event": "arrival" if not prev else "reappearance",
                    "hex": code,
                    "flight": flight,
                    "reg": reg,
                    "ts": last,
                }
            )
            seen[code] = [last, now]
        else:
            prev[0] = max(last, prev[0])
    return events


def run():
    url = os.environ["SKY_WEBHOOK"]
    dest = urlsplit(url)
    watch = {s.strip().upper() for s in os.environ["SKY_WATCH"].split(",") if s.strip()}
    if dest.scheme != "https" or not dest.hostname or not watch:
        raise SystemExit("Configure an HTTPS destination and at least one aircraft")
    cooldown = max(60, int(os.getenv("SKY_COOLDOWN", "900")))
    state = ROOT / "alerts.json"
    data = (
        json.loads(state.read_text()) if state.exists() else {"seen": {}, "queue": []}
    )
    db = connect(ROOT, True)

    def save():
        tmp = state.with_suffix(".tmp")
        tmp.write_text(json.dumps(data))
        tmp.replace(state)

    while True:
        now = int(time.time())
        events = scan(db, watch, data["seen"], now, cooldown)
        queue = data["queue"]
        queue.extend([now, 0, e] for e in events)
        if events or now // 5 % 6 == 0:
            save()
        for item in queue[:]:
            due, count, event = item
            if due > now:
                continue
            try:
                ok = deliver(url, event)
            except (OSError, ValueError):
                ok = False
            if ok or count >= 3:
                queue.remove(item)
                if not ok:
                    print("Delivery failed after four attempts", flush=True)
            else:
                item[:2] = [now + (5, 30, 120)[count], count + 1]
            save()
            break
        time.sleep(5)


if __name__ == "__main__":
    run()
