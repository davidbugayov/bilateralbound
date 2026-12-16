"""Daily SQLite online backup. Run as the bot service owner."""
import os
import sqlite3
import sys
from contextlib import closing
from datetime import date
from pathlib import Path

os.umask(0o077)
source, directory = map(Path, sys.argv[1:])
directory.mkdir(mode=0o700, parents=True, exist_ok=True)
target = directory / f"reminders-{date.today().isoformat()}.sqlite"
temporary = target.with_suffix(".tmp")
with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as db:
    with closing(sqlite3.connect(temporary)) as backup:
        db.backup(backup)
        if backup.execute("PRAGMA integrity_check").fetchone() != ("ok",):
            raise RuntimeError("Backup integrity check failed")
temporary.replace(target)
for old in sorted(directory.glob("reminders-????-??-??.sqlite"))[:-7]:
    old.unlink()
