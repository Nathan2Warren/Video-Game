"""The Miami build ends with the kit classifier (#1348): the command, its root and both callers."""
from pathlib import Path
import unittest
from unittest.mock import Mock

import kit_step

HERE = Path(__file__).resolve().parent


class TestKitStep(unittest.TestCase):
    def test_runs_the_classifier_from_the_repo_root(self):
        runner = Mock(return_value=Mock(returncode=0))
        self.assertEqual(kit_step.run(runner=runner), 0)
        args, kwargs = runner.call_args
        self.assertEqual(args[0], ["pnpm", "--silent", "--filter", "@game/miami", "kit"])
        self.assertEqual(kwargs["cwd"], kit_step.ROOT)
        self.assertTrue((kit_step.ROOT / "tools/miami/src/kit-classify.ts").exists())

    def test_check_passes_the_flag_and_reports_failure(self):
        runner = Mock(return_value=Mock(returncode=1))
        self.assertEqual(kit_step.run(check=True, runner=runner), 1)
        self.assertEqual(runner.call_args[0][0][-2:], ["--", "--check"])

    def test_both_builds_that_write_buildings_json_end_with_it(self):
        for name in ("build.py", "lidar_trace.py"):
            self.assertIn("kit_step.run(", (HERE / name).read_text("utf-8"), name)


if __name__ == "__main__":
    unittest.main()
