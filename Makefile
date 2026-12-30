.PHONY: setup check lessons build-web wheel layout

setup: ## Install both halves' dependencies and the git hooks
	uv sync --locked
	pnpm -C web install --frozen-lockfile
	uv run --locked lefthook install

check: ## THE gate: format, lint, types, unit tests and unused code
	@uv run --quiet --locked python scripts/check.py

lessons: ## Show which checks failed most often, across all worktrees
	@uv run --quiet --no-project scripts/failure_log.py

build-web: ## Compile web/ into src/mopidy_coffee/static/
	pnpm -C web run build

layout: build-web ## Check the layouts in a real browser, without Mopidy
	pnpm -C web run layout $(LAYOUT_ARGS)

wheel: build-web ## Build the wheel via the sdist and directly, and check both
	rm -rf build dist
	uv build
	uv build --wheel --out-dir dist/direct
	uv run --no-project scripts/check_wheel.py dist/*.whl dist/direct/*.whl
