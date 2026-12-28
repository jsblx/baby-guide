"""Builds and test runs rewrite their output, so none of it may be in the repository.

.gitignore alone does not ensure that: it has no effect on a file that is already tracked.
"""

import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).parent.parent
GENERATED = ("web/build", "web/.react-router", "web/test-results", "web/playwright-report", "web/node_modules")


def git(*args):
    done = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True)
    return done.returncode, [name for name in done.stdout.split("\0") if name], done.stderr


@unittest.skipUnless((ROOT / ".git").exists(), "a copy without its git history has no tracked files")
class GeneratedFilesTest(unittest.TestCase):
    def test_no_tracked_file_is_one_that_gitignore_lists(self):
        code, tracked, error = git("ls-files", "-z", "--cached", "--ignored", "--exclude-per-directory=.gitignore")
        self.assertEqual(0, code, error)
        self.assertEqual([], tracked, "take these out with: git rm -r --cached")

    def test_gitignore_lists_every_generated_folder(self):
        for folder in GENERATED:
            with self.subTest(folder):
                # --no-index: also answer for files that are tracked. The setting leaves out the user's own list.
                code, _, error = git("-c", "core.excludesFile=", "check-ignore", "--no-index", "-q", f"{folder}/file")
                self.assertEqual(0, code, error or "not ignored")


if __name__ == "__main__":
    unittest.main()
