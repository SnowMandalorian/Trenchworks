"""Synthetic-only resumable inventory spike: Python stdlib on Linux.
No supported invocation takes a filesystem root or uses the installed app.
All temporary source files and the receipt database are generated below.
"""
import contextlib
import itertools
import json
import os
import pathlib
import resource
import sqlite3
import stat
import tempfile
import time

PAGE = 768                    # traversal or final validation entries per commit
DIR_LIMIT = 32768             # bound sorting memory; wider folders remain partial
SIZE_LIMIT = 256 * 1024**2
DIR_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


@contextlib.contextmanager
def open_dir(root, rel):
    fd = os.open(root, DIR_FLAGS)
    try:
        for part in rel.split('/') if rel else ():
            assert part not in ('', '.', '..')
            new = os.open(part, DIR_FLAGS, dir_fd=fd)
            os.close(fd)
            fd = new
        yield fd
    finally:
        os.close(fd)


def stamp(fd):
    s = os.fstat(fd)
    return json.dumps([s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns])


def directory_names(fd):
    with os.scandir(fd) as entries:
        names = [entry.name for entry in itertools.islice(entries, DIR_LIMIT + 1)]
    if len(names) > DIR_LIMIT:
        raise RuntimeError('wide directory: stop without declaring completion')
    return sorted(names)


def connect(db):
    return contextlib.closing(sqlite3.connect(db, timeout=10))


def init(db):
    with connect(db) as c:
        c.executescript("""
        CREATE TABLE dirs(path TEXT PRIMARY KEY, cursor TEXT NOT NULL DEFAULT '',
                          fingerprint TEXT, done INTEGER NOT NULL DEFAULT 0,
                          checked INTEGER NOT NULL DEFAULT 0);
        INSERT INTO dirs(path) VALUES ('');
        CREATE TABLE items(path TEXT PRIMARY KEY, size INTEGER NOT NULL, mtime INTEGER NOT NULL);
        CREATE TABLE issues(path TEXT, reason TEXT, PRIMARY KEY(path,reason));
        CREATE TABLE meta(key TEXT PRIMARY KEY, value INTEGER NOT NULL);
        INSERT INTO meta VALUES ('complete',0);
        """)


def advance(root, db, interrupt=False):
    """Advance only one bounded transaction; cursor and rows commit together."""
    with connect(db) as c:
        c.execute('BEGIN IMMEDIATE')
        left, touched = PAGE, 0
        while left:
            task = c.execute('SELECT path,cursor,fingerprint FROM dirs WHERE NOT done ORDER BY path LIMIT 1').fetchone()
            if task:
                rel, cursor, fingerprint = task
                try:
                    with open_dir(root, rel) as fd:
                        prior = stamp(fd)
                        if fingerprint is not None and fingerprint != prior:
                            raise RuntimeError('directory changed since last page')
                        names = directory_names(fd)
                        from_index = 0
                        if cursor:
                            import bisect
                            from_index = bisect.bisect_right(names, cursor)
                        page = names[from_index:from_index + left]
                        c.execute('SAVEPOINT dir_page')
                        try:
                            for name in page:
                                path = f'{rel}/{name}' if rel else name
                                entry = os.stat(name, dir_fd=fd, follow_symlinks=False)
                                if stat.S_ISDIR(entry.st_mode):
                                    c.execute('INSERT INTO dirs(path) VALUES (?)', (path,))
                                elif stat.S_ISLNK(entry.st_mode):
                                    c.execute('INSERT INTO issues VALUES (?,?)', (path, 'symlink excluded'))
                                elif stat.S_ISREG(entry.st_mode) and name.lower().endswith('.stl'):
                                    if 0 < entry.st_size <= SIZE_LIMIT:
                                        c.execute('INSERT INTO items VALUES (?,?,?)',
                                                  (path, entry.st_size, entry.st_mtime_ns))
                                    else:
                                        c.execute('INSERT INTO issues VALUES (?,?)', (path, 'STL size excluded'))
                                # Other file types are out of scope, not unavailable STLs.
                                if interrupt:
                                    os._exit(71) # realistic process death in the middle of a transaction
                            if stamp(fd) != prior:
                                raise RuntimeError('directory changed during page')
                        except BaseException:
                            c.execute('ROLLBACK TO dir_page')
                            raise
                        finally:
                            c.execute('RELEASE dir_page')
                        done = from_index + len(page) >= len(names)
                        c.execute('UPDATE dirs SET cursor=?,fingerprint=?,done=? WHERE path=?',
                                  (page[-1] if page else cursor, prior, done, rel))
                        charge = max(1, len(page))
                except (OSError, RuntimeError) as err:
                    c.execute('INSERT INTO issues VALUES (?,?)', (rel, type(err).__name__ + ': ' + str(err)))
                    c.execute('UPDATE dirs SET done=1,checked=1 WHERE path=?', (rel,))
                    charge = 1
            else:
                check = c.execute('SELECT path,fingerprint FROM dirs WHERE NOT checked ORDER BY path LIMIT 1').fetchone()
                if not check:
                    if not c.execute('SELECT 1 FROM issues LIMIT 1').fetchone():
                        c.execute("UPDATE meta SET value=1 WHERE key='complete'")
                    break
                rel, fingerprint = check
                try:
                    with open_dir(root, rel) as fd:
                        if stamp(fd) != fingerprint:
                            raise RuntimeError('directory changed before final validation')
                except (OSError, RuntimeError) as err:
                    c.execute('INSERT OR IGNORE INTO issues VALUES (?,?)', (rel, type(err).__name__ + ': ' + str(err)))
                c.execute('UPDATE dirs SET checked=1 WHERE path=?', (rel,))
                charge = 1
            left -= charge
            touched += charge
        c.commit()
        return touched


def state(db):
    with connect(db) as c:
        return {'models': c.execute('SELECT COUNT(*) FROM items').fetchone()[0],
                'directories_unfinished': c.execute('SELECT COUNT(*) FROM dirs WHERE NOT done OR NOT checked').fetchone()[0],
                'skips': c.execute('SELECT COUNT(*) FROM issues').fetchone()[0],
                'complete': bool(c.execute("SELECT value FROM meta WHERE key='complete'").fetchone()[0])}


def synthesize(root):
    root.mkdir()
    for dir_idx in range(27):
        group = root / f'group-{dir_idx:02d}'
        group.mkdir()
        for n in range(1000):
            ext = ['.STL', '.stl', '.StL'][n % 3] if n < 950 else '.txt'
            (group / f'item-{n:04d}{ext}').write_bytes(b'generated stub')


def main():
    with tempfile.TemporaryDirectory(prefix='toybox-resume-generated-') as scratch:
        scratch = pathlib.Path(scratch)
        root, db = scratch / 'generated', scratch / 'resume.sqlite'
        synthesize(root)
        init(db)
        start = time.perf_counter()
        durations = []
        def one():
            old = time.perf_counter()
            touched = advance(root, db)
            durations.append(1000 * (time.perf_counter() - old))
            return touched
        for _ in range(16):
            assert one() > 0
        recovery_points = []
        for expected_min in (10000, 18000):
            while state(db)['models'] <= expected_min:
                assert one() > 0
            checkpoint = state(db)
            assert expected_min < checkpoint['models'] < 25650 and not checkpoint['complete']
            child = os.fork()
            if child == 0:
                advance(root, db, interrupt=True)
                os._exit(72)
            _, result = os.waitpid(child, 0)
            assert os.waitstatus_to_exitcode(result) == 71
            assert state(db) == checkpoint, 'crash mutated committed receipt'
            recovery_points.append(checkpoint)
        while one():
            pass
        final = state(db)
        assert final == {'models': 25650, 'directories_unfinished': 0, 'skips': 0, 'complete': True}
        with connect(db) as c:
            expected = [f'group-{d:02d}/item-{n:04d}' + ['.STL','.stl','.StL'][n%3]
                        for d in range(27) for n in range(950)]
            got = [p for (p,) in c.execute('SELECT path FROM items ORDER BY path')]
            assert got == expected, 'no silent truncation, duplicate, or omission allowed'
        elapsed = 1000 * (time.perf_counter() - start)
        (root / 'excluded').symlink_to('group-00', target_is_directory=True)
        db2 = scratch / 'failure.sqlite'
        init(db2)
        advance(root, db2)
        (root / 'group-00' / 'new.stl').write_bytes(b'fixture change')
        while advance(root, db2):
            pass
        failure = state(db2)
        assert failure['skips'] == 2 and not failure['complete']
        # Separate missing/replaced-root case. Work never accepts an external root.
        missing = scratch / 'missing.sqlite'
        init(missing)
        advance(scratch / 'missing-generated-root', missing)
        assert state(missing)['skips'] == 1 and not state(missing)['complete']
        blocked = root / 'denied-generated'
        blocked.mkdir()
        (blocked / 'hidden.stl').write_bytes(b'fixture')
        inaccessible = scratch / 'inaccessible.sqlite'
        init(inaccessible)
        assert os.geteuid() != 0, 'ACL control requires an ordinary user'
        blocked.chmod(0)
        try:
            while advance(root, inaccessible):
                pass
            denied = state(inaccessible)
            with connect(inaccessible) as c:
                assert 'PermissionError' in c.execute(
                    'SELECT reason FROM issues WHERE path=?', (blocked.name,)).fetchone()[0]
            assert denied['skips'] == 2 and not denied['complete'] # symlink and denied subdirectory
        finally:
            blocked.chmod(0o700)
        print(json.dumps({
            'generated_files': 27000, 'excluded_non_stl': 1350,
            'eligible': 25650, 'bounded_steps': len(durations),
            'max_entries_per_commit': PAGE, 'resume_at': recovery_points,
            'forced_mid_write_process_exit': 71, 'transaction_rolled_back': True,
            'final': final, 'elapsed_ms': round(elapsed, 1),
            'median_step_ms': round(sorted(durations)[len(durations)//2], 1),
            'max_step_ms': round(max(durations), 1),
            'peak_process_rss_mib': round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024, 1),
            'receipt_bytes': db.stat().st_size, 'fixture_payload_bytes_read': 0,
            'mutation_and_symlink_control': failure, 'missing_root_complete': False,
            'denied_subdirectory_control': denied
        }, indent=2))


if __name__ == '__main__':
    main()
