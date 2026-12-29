import os

import pytest


@pytest.fixture(autouse=True)
def _forget_the_calling_repository(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep tests away from the real repository.

    Git hooks run `make check` with GIT_DIR set, and then every git command in a
    test would act on this repository instead of the test's temporary one.
    """
    for name in list(os.environ):
        if name.startswith("GIT_"):
            monkeypatch.delenv(name)
