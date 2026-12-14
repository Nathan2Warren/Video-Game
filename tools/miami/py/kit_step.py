"""MI7 (#1348): the kit classifier as the last step of the Miami build.

The classifier is TypeScript (tools/miami/src/kit-classify.ts, the one rule table) and reads only committed tables, so
it runs on its own in about two seconds: `pnpm --filter @game/miami kit` writes assets/miami/kit.json and `-- --check`
fails when it is stale. build.py and lidar_trace.py call `run()` after they write buildings.json, so the full build
always leaves kit.json current; the slow LiDAR work never has to run again to re-classify.
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]          # repo root
COMMAND = ["pnpm", "--silent", "--filter", "@game/miami", "kit"]


def command(check: bool = False) -> list[str]:
    return COMMAND + (["--", "--check"] if check else [])


def run(check: bool = False, runner=subprocess.run) -> int:
    """Runs the classifier from the repo root; returns its exit code (non-zero when kit.json is stale under --check)."""
    res = runner(command(check), cwd=ROOT)
    if res.returncode != 0:
        print("kit classifier failed: run `pnpm --filter @game/miami kit`", file=sys.stderr)
    return res.returncode


if __name__ == "__main__":
    sys.exit(run("--check" in sys.argv[1:]))
