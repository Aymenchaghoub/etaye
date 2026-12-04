import os
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

LOCK_SCRIPT = Path(__file__).resolve().with_name("staging_delivery_lock.sh")
GUID = "11111111-1111-1111-1111-111111111111"

FAKE_GH = r"""#!/usr/bin/env bash
set -euo pipefail
case "$1:$2" in
  api:repos/*/environments/staging/variables/STAGING_DELIVERY_LOCK)
    val=$(cat "$STATE/gh_lock")
    if [ "$val" = "MISSING" ]; then
      echo "gh: Not Found (HTTP 404)" >&2
      exit 1
    fi
    if [ "$val" = "ERROR" ]; then
      echo "gh: Bad Gateway (HTTP 502)" >&2
      exit 1
    fi
    printf '%s\n' "$val"
    ;;
  variable:set)
    val=""
    while [ $# -gt 0 ]; do case "$1" in --body) val=$2 ;; esac; shift; done
    printf '%s' "$val" > "$STATE/gh_lock"
    ;;
  variable:delete)
    printf 'MISSING' > "$STATE/gh_lock"
    ;;
  run:list)
    wf=""
    while [ $# -gt 0 ]; do case "$1" in --workflow) wf=$2 ;; esac; shift; done
    if [ "$wf" = "${BUSY_WORKFLOW:-}" ]; then echo "1"; else echo "0"; fi
    ;;
esac
"""

FAKE_AZ = r"""#!/usr/bin/env bash
set -euo pipefail
method=$3
body=""
while [ $# -gt 0 ]; do case "$1" in --body) body=$2 ;; esac; shift; done
if [ "$method" = "get" ]; then
  if [ -f "$STATE/az_tags.json" ]; then
    printf '{"tags":%s}\n' "$(cat "$STATE/az_tags.json")"
  else
    val=$(cat "$STATE/az_lock")
    if [ "$val" = "MISSING" ]; then
      echo '{"tags":{"SourceSha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}'
    else
      printf '{"tags":{"SourceSha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","DeliveryLock":"%s"}}\n' "$val"
    fi
  fi
else
  python3 -c 'import json, os, sys
tags = json.loads(sys.argv[1])["tags"]
state = os.environ["STATE"]
open(state + "/az_tags.json", "w").write(json.dumps(tags))
open(state + "/az_lock", "w").write(tags.get("DeliveryLock", "MISSING"))
open(state + "/az_sha", "w").write(tags.get("SourceSha", "MISSING"))' "$body"
fi
"""


class StagingDeliveryLockTest(unittest.TestCase):
    def run_lock(self, action, gh_initial="MISSING", az_initial="MISSING", busy=""):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            state = root / "state"
            state.mkdir()
            (state / "gh_lock").write_text(gh_initial)
            (state / "az_lock").write_text(az_initial)
            bin_dir = root / "bin"
            bin_dir.mkdir()
            for name, content in (("gh", FAKE_GH), ("az", FAKE_AZ)):
                p = bin_dir / name
                p.write_text(content)
                p.chmod(p.stat().st_mode | stat.S_IXUSR)
            env = {
                **os.environ,
                "PATH": f"{bin_dir}:{os.environ['PATH']}",
                "STATE": str(state),
                "AZURE_SUBSCRIPTION_ID": GUID,
                "BUSY_WORKFLOW": busy,
            }
            res = subprocess.run(
                ["bash", str(LOCK_SCRIPT), action],
                env=env, capture_output=True, text=True, check=False,
            )
            sha_file = state / "az_sha"
            if res.returncode == 0 and sha_file.exists():
                self.assertEqual(sha_file.read_text(), "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
            return res, (state / "gh_lock").read_text(), (state / "az_lock").read_text()

    def test_acquire_status_and_release_lifecycle(self):
        res, gh_val, az_val = self.run_lock("acquire")
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual((gh_val, az_val), ("true", "true"))
        self.assertIn("LOCKED", res.stdout)

        res2, _, _ = self.run_lock("status", gh_initial="true", az_initial="true")
        self.assertEqual(res2.returncode, 0, res2.stderr)
        self.assertIn("LOCKED", res2.stdout)

        res3, gh_rel, az_rel = self.run_lock("release", gh_initial="true", az_initial="true")
        self.assertEqual(res3.returncode, 0, res3.stderr)
        self.assertEqual((gh_rel, az_rel), ("MISSING", "false"))
        self.assertIn("UNLOCKED", res3.stdout)

    def test_incoherent_ambiguous_or_active_runs_fail_closed(self):
        res_incoherent, _, _ = self.run_lock("status", gh_initial="true", az_initial="false")
        self.assertNotEqual(res_incoherent.returncode, 0)
        self.assertIn("INCOHERENT", res_incoherent.stderr)

        res_ambiguous, _, _ = self.run_lock("status", gh_initial="yes", az_initial="MISSING")
        self.assertNotEqual(res_ambiguous.returncode, 0)
        self.assertIn("AMBIGUOUS", res_ambiguous.stderr)

        res_busy_acquire, _, _ = self.run_lock("acquire", busy="deliver-staging.yml")
        self.assertNotEqual(res_busy_acquire.returncode, 0)
        self.assertIn("still active", res_busy_acquire.stderr)

        res_busy_release, gh_after, az_after = self.run_lock("release", gh_initial="true", az_initial="true", busy="deploy-demo.yml")
        self.assertNotEqual(res_busy_release.returncode, 0)
        self.assertEqual((gh_after, az_after), ("true", "true"))

        res_transient_err, _, _ = self.run_lock("status", gh_initial="ERROR", az_initial="MISSING")
        self.assertNotEqual(res_transient_err.returncode, 0)
        self.assertIn("502", res_transient_err.stderr)
        self.assertNotIn("UNLOCKED", res_transient_err.stdout)


if __name__ == "__main__":
    unittest.main()
