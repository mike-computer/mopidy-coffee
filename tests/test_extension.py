import configparser

from mopidy import ext

from mopidy_coffee import Extension
from mopidy_coffee.frontend import CoffeeFrontend
from mopidy_coffee.web import make_routes


def test_default_config_is_valid_and_enabled() -> None:
    extension = Extension()
    parser = configparser.RawConfigParser()
    parser.read_string(extension.get_default_config())

    values, errors = extension.get_config_schema().deserialize(
        dict(parser["coffee"]),
    )

    assert errors == {}
    assert values == {
        "enabled": True,
        "path": "/",
        "template": "pour",
        "play_now": True,
        "play_next": True,
        "play_again": "add",
    }


def test_setup_registers_the_web_app_and_the_event_listener() -> None:
    registry = ext.Registry()

    Extension().setup(registry)

    assert registry["http:app"] == [{"name": "coffee", "factory": make_routes}]
    assert registry["frontend"] == [CoffeeFrontend]


def test_an_unknown_way_to_play_again_is_reported() -> None:
    schema = Extension().get_config_schema()

    _, errors = schema.deserialize({"play_again": "now"})

    assert "play_again" in errors
