# mopidy-coffee

A shared jukebox web client for [Mopidy](https://mopidy.com) 4: several people control one queue from their phones.

> Early development. The page is still a placeholder; see the [roadmap](https://github.com/mike-computer/mopidy-coffee/blob/main/openspec/ROADMAP.md).

Everyone who can open the page has full control. There are no accounts, so run it only on a network you trust.

## Configuration

The extension is served at `/coffee/` on Mopidy's HTTP server and is enabled by default:

```ini
[coffee]
enabled = true
```

## Development

You need [uv](https://docs.astral.sh/uv/), Node.js 24, [pnpm](https://pnpm.io), `jq`, Docker, and the system packages listed under "Environment" in [CLAUDE.md](https://github.com/mike-computer/mopidy-coffee/blob/main/CLAUDE.md).

```bash
make setup   # dependencies and git hooks
make check   # format, lint, types, tests, unused code
make wheel   # build the wheel and check that it contains the frontend
```

To try it in a real Mopidy with test tones and YouTube:

```bash
docker compose -f dev/mopidy/compose.yaml up -d --build --wait
# then open http://localhost:6690/coffee/
```

`pnpm -C web dev` serves the frontend with hot reload against that Mopidy.

## License

[Apache-2.0](LICENSE)
