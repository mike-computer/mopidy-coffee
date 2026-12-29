"""Keep tests away from the real repository.

Git hooks run `make check` with GIT_DIR set, and then every git command in a test
would act on this repository instead of the test's temporary one. This runs on
import, before any test module is collected or fixture is set up.
"""

import os

for name in list(os.environ):
    if name.startswith("GIT_"):
        del os.environ[name]
