import re

SEGMENT = re.compile(r"[A-Za-z0-9._~-]+")


def normalize_web_path(value: str) -> str:
    """Return "/", or the path with a leading and without a trailing slash."""
    path = value.strip("/")
    if not path:
        return "/"
    segments = path.split("/")
    if segments[0] == "mopidy":
        msg = "/mopidy is reserved for Mopidy itself; choose another path."
        raise ValueError(msg)
    if any(not SEGMENT.fullmatch(name) or name in (".", "..") for name in segments):
        msg = (
            "must be / or a path such as /party or /party/box. Each part may contain"
            " letters, digits and . _ ~ -, but must not be . or .. itself."
        )
        raise ValueError(msg)
    return "/" + path
