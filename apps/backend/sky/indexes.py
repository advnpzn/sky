"""Disposable accelerators for the v1 archive. Only the recorder advances cursors."""

from .db import ROOT, backup, connect

# Progress and derived rows commit together. Triggers cover changes behind the
# cursor. New rows ahead of it are picked up by the next ordered batch.
TABLES = ("aircraft", "sessions")
COLUMNS = ("hex,type,reg,model,operator", "hex,flight,operator")
DDL = """
CREATE TABLE sky_derived(version INTEGER,ready INTEGER,aircraft INTEGER,sessions INTEGER,
 point_ts INTEGER, point_sid INTEGER, search INTEGER);
CREATE TABLE sky_cells(day INTEGER,y INTEGER,x INTEGER,hits INTEGER,PRIMARY KEY(day,y,x)) WITHOUT ROWID;
CREATE TABLE sky_counts(hex TEXT PRIMARY KEY,n INTEGER,highest,fastest,longest) WITHOUT ROWID;
CREATE TABLE sky_ranks(kind TEXT,name,n INTEGER,PRIMARY KEY(kind,name)) WITHOUT ROWID;
"""


def enabled(db):
    return (
        db.execute(
            "SELECT 1 FROM sqlite_schema WHERE name='sky_derived' AND type='table'"
        ).fetchone()
        is not None
    )


def ready(db, search=False):
    if not enabled(db):
        return False
    check = " AND search=1" if search else ""
    return (
        db.execute(
            "SELECT 1 FROM sky_derived WHERE version=1 AND ready=1" + check
        ).fetchone()
        is not None
    )


def drop(db):
    with db:
        for name in ("aircraft", "sessions"):
            for action in ("insert", "update"):
                db.execute(f"DROP TRIGGER IF EXISTS sky_{name}_{action}")
            db.execute(f"DROP TABLE IF EXISTS sky_{name}_fts")
        for name in (
            "totals_insert",
            "totals_update",
            "operators_insert",
            "operators_update",
            "altitudes_insert",
            "altitudes_update",
        ):
            db.execute("DROP TRIGGER IF EXISTS sky_" + name)
        for name in ("counts", "ranks", "cells", "derived"):
            db.execute("DROP TABLE IF EXISTS sky_" + name)


def install(db):
    search = db.fts5_tokenizer_available("trigram")
    with db:
        db.execute(DDL)
        db.execute("INSERT INTO sky_derived VALUES(1,0,0,0,0,0,?)", (int(search),))
        if search:
            for name, cols in zip(TABLES, COLUMNS):
                fts = f"sky_{name}_fts"
                db.execute(
                    f"CREATE VIRTUAL TABLE {fts} USING fts5({cols}, tokenize='trigram')"
                )
                values = ",".join("new." + c for c in cols.split(","))
                changed = " OR ".join(
                    f"new.{c} IS NOT old.{c}" for c in cols.split(",")
                )
                for action, event, guard in (
                    ("insert", "INSERT", "ready=1"),
                    (
                        "update",
                        f"UPDATE OF {cols}",
                        f"(ready=1 OR new.rowid<={name}) AND ({changed})",
                    ),
                ):
                    db.execute(f"""CREATE TRIGGER sky_{name}_{action} AFTER {event} ON {name}
                      WHEN (SELECT {guard} FROM sky_derived)
                      BEGIN DELETE FROM {fts} WHERE rowid=new.rowid;
                        INSERT INTO {fts}(rowid,{cols}) VALUES(new.rowid,{values}); END""")
        # The raw archive is append-only. Session extrema and duration only increase.
        for action, event, guard in (
            ("insert", "INSERT", "ready=1"),
            (
                "update",
                "UPDATE OF last,highest,fastest,operator",
                "ready=1 OR new.id<=sessions",
            ),
        ):
            fresh = int(action == "insert")
            db.execute(f"""CREATE TRIGGER sky_totals_{action} AFTER {event} ON sessions
            WHEN (SELECT {guard} FROM sky_derived)
            BEGIN
             INSERT INTO sky_counts VALUES(new.hex,{fresh},new.highest,new.fastest,new.last-new.first)
             ON CONFLICT(hex) DO UPDATE SET n=n+excluded.n,
              highest=CASE WHEN highest IS NULL OR excluded.highest>highest THEN excluded.highest ELSE highest END,
              fastest=CASE WHEN fastest IS NULL OR excluded.fastest>fastest THEN excluded.fastest ELSE fastest END,
              longest=max(longest,excluded.longest);
            END""")
        for kind, expr in (
            ("operators", "operator"),
            ("altitudes", "cast(@.highest/5000 as integer)*5000"),
        ):
            col = "operator" if kind == "operators" else "highest"
            new = "new.operator" if kind == "operators" else expr.replace("@", "new")
            old = new.replace("new.", "old.")
            for action, event, guard in (
                ("insert", "INSERT", "ready=1"),
                (
                    "update",
                    "UPDATE OF " + col,
                    "(ready=1 OR new.id<=sessions) AND " + new + " IS NOT " + old,
                ),
            ):
                remove = (
                    ""
                    if action == "insert"
                    else f"UPDATE sky_ranks SET n=n-1 WHERE kind='{kind}' AND name={old};"
                )
                db.execute(f"""CREATE TRIGGER sky_{kind}_{action} AFTER {event} ON sessions
                WHEN (SELECT {guard} FROM sky_derived)
                BEGIN
                 {remove}
                 INSERT INTO sky_ranks SELECT '{kind}',{new},1 WHERE {new} IS NOT NULL
                 ON CONFLICT(kind,name) DO UPDATE SET n=n+1;
                END""")


def advance(db, size=500):
    """One bounded batch. Run between observations and resume after a restart."""
    if not enabled(db):
        return False
    with db:
        version, done, a, s, ts, sid, search = db.execute(
            "SELECT * FROM sky_derived"
        ).fetchone()
        if version != 1:
            return False
        if not done:
            for name, cols, low in zip(TABLES, COLUMNS, (a, s)):
                ids = db.execute(
                    f"SELECT rowid FROM {name} WHERE rowid>? ORDER BY rowid LIMIT ?",
                    (low, size),
                ).fetchall()
                if not ids:
                    continue
                high = ids[-1][0]
                where = " WHERE rowid>? AND rowid<=?"
                if search:
                    db.execute(
                        f"INSERT INTO sky_{name}_fts(rowid,{cols}) SELECT rowid,{cols} FROM {name}"
                        + where,
                        (low, high),
                    )
                if name == "sessions":
                    db.execute(
                        """INSERT INTO sky_counts SELECT hex,count(*),max(highest),max(fastest),max(last-first)
                        FROM sessions WHERE id>? AND id<=? GROUP BY hex ON CONFLICT(hex) DO UPDATE SET
                        n=n+excluded.n, longest=max(longest,excluded.longest),
                        highest=CASE WHEN highest IS NULL OR excluded.highest>highest THEN excluded.highest ELSE highest END,
                        fastest=CASE WHEN fastest IS NULL OR excluded.fastest>fastest THEN excluded.fastest ELSE fastest END""",
                        (low, high),
                    )
                    for kind, col in (
                        ("operators", "operator"),
                        ("altitudes", "cast(highest/5000 as integer)*5000"),
                    ):
                        db.execute(
                            f"""INSERT INTO sky_ranks SELECT '{kind}',{col},count(*) FROM sessions
                        WHERE id>? AND id<=? AND {col} IS NOT NULL GROUP BY 2
                        ON CONFLICT(kind,name) DO UPDATE SET n=n+excluded.n""",
                            (low, high),
                        )
                db.execute(f"UPDATE sky_derived SET {name}=?", (high,))
                return True
            if (
                db.execute("SELECT coalesce(sum(n),0) FROM sky_counts").get
                != db.execute("SELECT count(*) FROM sessions").get
            ):
                raise RuntimeError("Session totals mismatch")
            if search:
                for name in TABLES:
                    if (
                        db.execute(f"SELECT count(*) FROM sky_{name}_fts").get
                        != db.execute(f"SELECT count(*) FROM {name}").get
                    ):
                        raise RuntimeError("Search count mismatch")
            db.execute("UPDATE sky_derived SET ready=1")
        # Points arrive in chronological order, with one frame per transaction.
        rows = db.execute(
            """SELECT ts,session,lat,lon FROM points WHERE ts>=? AND (ts,session)>(?,?)
                ORDER BY ts,session LIMIT ?""",
            (ts, ts, sid, size * 4),
        ).fetchall()
        if rows:
            from collections import Counter

            cells = Counter(
                (t // 86400 * 86400, round(y * 20), round(x * 20))
                for t, _, y, x in rows
                if y is not None and x is not None
            )
            db.executemany(
                "INSERT INTO sky_cells VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET hits=hits+excluded.hits",
                ((*key, n) for key, n in cells.items()),
            )
            db.execute("UPDATE sky_derived SET point_ts=?,point_sid=?", rows[-1][:2])
        return len(rows) == size * 4


def manage(action, root=ROOT):
    if not (root / "sky.db").is_file():
        raise FileNotFoundError("Set SKY_DATA to an existing Sky archive")
    db = connect(root, readonly=action == "status")
    if action == "status":
        return (
            db.execute("SELECT * FROM sky_derived").fetchone()
            if enabled(db)
            else "disabled"
        )
    if action not in ("prepare", "rebuild", "remove"):
        raise ValueError(action)
    if action == "prepare" and enabled(db):
        return "already prepared"
    snapshot = backup(root)
    with db:
        if enabled(db):
            drop(db)
        if action != "remove":
            install(db)
    return str(snapshot)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["prepare", "rebuild", "remove", "status"])
    print(manage(parser.parse_args().action))
