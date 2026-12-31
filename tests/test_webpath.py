"""The config value `coffee/path`, read the way Mopidy reads it."""

import pytest

from mopidy_coffee import Extension


def read_path(value: str) -> tuple[str | None, dict[str, str]]:
    schema = Extension().get_config_schema()
    given = {
        "enabled": "true",
        "path": value,
        "template": "pour",
        "play_now": "true",
        "play_next": "true",
        "play_again": "add",
    }
    values, errors = schema.deserialize(given)
    return values.get("path"), errors


@pytest.mark.parametrize(
    ("value", "path"),
    [
        ("/", "/"),
        ("party", "/party"),
        ("/party", "/party"),
        ("/party/", "/party"),
        ("party/box/", "/party/box"),
        ("/A-z_0.9~", "/A-z_0.9~"),
    ],
)
def test_equivalent_spellings_of_a_path_are_the_same_path(
    value: str, path: str
) -> None:
    assert read_path(value) == (path, {})


@pytest.mark.parametrize(
    "value", ["/a b", "/a%20b", "/a//b", "/../x", "/x/.", "/ä", "/a|b", "/a?b"]
)
def test_an_invalid_path_is_a_configuration_error(value: str) -> None:
    _, errors = read_path(value)

    assert list(errors) == ["path"]
    assert "letters, digits" in errors["path"]


def test_an_empty_path_is_a_configuration_error() -> None:
    _, errors = read_path("")

    assert errors == {"path": "must be set."}


@pytest.mark.parametrize("value", ["/mopidy", "mopidy/", "/mopidy/party"])
def test_a_path_that_belongs_to_mopidy_is_a_configuration_error(value: str) -> None:
    _, errors = read_path(value)

    assert list(errors) == ["path"]
    assert "/mopidy is reserved" in errors["path"]


def test_a_path_that_only_starts_like_mopidy_is_accepted() -> None:
    assert read_path("/mopidyparty") == ("/mopidyparty", {})
