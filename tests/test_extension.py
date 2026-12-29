import configparser
from unittest import mock

from mopidy import ext

from mopidy_coffee import Extension
from mopidy_coffee.web import make_routes


def test_default_config_is_valid_and_enabled() -> None:
    extension = Extension()
    parser = configparser.RawConfigParser()
    parser.read_string(extension.get_default_config())

    values, errors = extension.get_config_schema().deserialize(
        dict(parser["coffee"]),
    )

    assert errors == {}
    assert values == {"enabled": True, "path": "/"}


def test_setup_registers_the_web_app_under_the_coffee_prefix() -> None:
    registry = mock.Mock(spec=ext.Registry)

    Extension().setup(registry)

    registry.add.assert_called_once_with(
        "http:app",
        {"name": "coffee", "factory": make_routes},
    )
