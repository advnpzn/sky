import fcntl
import os
import shutil
import time
from pathlib import Path

import apsw

ROOT = Path(os.getenv("SKY_DATA", "/var/lib/sky"))
FEED = Path(os.getenv("SKY_FEED", "/run/readsb"))
GIB = 1024**3


def connect(root=ROOT, readonly=False):
    path = str(root / "sky.db")
    if readonly:
        db = apsw.Connection(path, flags=apsw.SQLITE_OPEN_READONLY)
        db.execute("PRAGMA query_only=ON")
    else:
        root.mkdir(exist_ok=True, parents=True)
        db = apsw.Connection(path)
        db.execute("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON")
        version = db.pragma("user_version")
        if version == 0:
            with db:
                db.execute(Path(__file__).with_name("schema.sql").read_text())
        elif version != 1:
            raise RuntimeError("Unsupported Sky database version")
    db.set_busy_timeout(3000)
    return db


def backup(root=ROOT):
    with (root / ".backup.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return _snapshot(root)


def _snapshot(root):
    db = connect(root, True)
    if shutil.disk_usage(root).free < 20 * GIB + db.pragma("page_count") * db.pragma(
        "page_size"
    ):
        raise RuntimeError("Insufficient backup space")
    directory = root / "backups"
    directory.mkdir(exist_ok=True)
    tmp = directory / "snapshot.tmp"
    target = apsw.Connection(str(tmp))
    try:
        with target.backup("main", db, "main") as copy:
            while not copy.step(512):
                time.sleep(0.01)
        if target.pragma("quick_check") != "ok":
            raise RuntimeError("Backup integrity check failed")
        target.pragma("journal_mode", "delete")
    finally:
        target.close()
    check = apsw.Connection(str(tmp), flags=apsw.SQLITE_OPEN_READONLY)
    try:
        if check.pragma("integrity_check") != "ok" or check.pragma("user_version") != 1:
            raise RuntimeError("Snapshot verification failed")
    finally:
        check.close()
    result = tmp.replace(directory / f"sky-{time.time_ns()}.db")
    for old in sorted(directory.glob("sky-*.db"))[:-3]:
        old.unlink()
    return result


if __name__ == "__main__":
    backup()
