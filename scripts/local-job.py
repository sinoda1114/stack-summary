#!/usr/bin/env python3
"""Run stack-summary test and build jobs one at a time on this Mac."""

import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time


def run_job(commands, lock_fd=None):
    received = None
    child = None
    deadline = None

    def forward(signum, _frame):
        nonlocal received, deadline
        received = signum
        if deadline is None:
            deadline = time.monotonic() + 5
        if child is not None:
            try:
                os.killpg(child.pid, signum)
            except ProcessLookupError:
                pass

    for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(signum, forward)

    for command in commands:
        if received:
            return 128 + received
        child = subprocess.Popen(
            command,
            start_new_session=True,
            pass_fds=() if lock_fd is None else (lock_fd,),
        )
        if received:
            forward(received, None)
        while child.poll() is None:
            if deadline is not None and time.monotonic() >= deadline:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            time.sleep(0.05)
        result = child.returncode
        # Keep the slot while any same-group descendants are still alive.
        while True:
            try:
                expired = deadline is not None and time.monotonic() >= deadline
                os.killpg(child.pid, signal.SIGKILL if expired else 0)
            except ProcessLookupError:
                break
            time.sleep(0.05)
        child = None
        if received:
            return 128 + received
        if result:
            return result if result > 0 else 128 - result
    return 0


def main():
    import fcntl

    kind, payload = sys.argv[1:]
    commands = json.loads(payload)
    folder = Path.home() / "Library" / "Application Support" / "stack-summary"
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (folder / "local-job.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(f"[stack-summary] {kind}: waiting for a test or build", flush=True)
            fcntl.flock(lock, fcntl.LOCK_EX)
        print(f"[stack-summary] {kind}: acquired slot", flush=True)
        return run_job(commands, lock.fileno())


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
