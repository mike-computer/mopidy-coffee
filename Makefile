# The end-to-end tests have a Mopidy of their own, one per checkout.
E2E_PROJECT ?= mopidy-coffee-e2e-$(firstword $(shell echo '$(CURDIR)' | cksum))
E2E_PORT ?= 6795
E2E_PATH_PORT ?= 6796
E2E_COMPOSE = docker compose -f dev/mopidy/compose.yaml -f dev/mopidy/compose.e2e.yaml

.PHONY: setup check lessons build-web wheel layout e2e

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

e2e: export COMPOSE_PROJECT_NAME = $(E2E_PROJECT)
e2e: export MOPIDY_COFFEE_PORT = $(E2E_PORT)
e2e: export MOPIDY_COFFEE_PATH_PORT = $(E2E_PATH_PORT)
e2e: ## End-to-end tests against a real Mopidy, which is removed afterwards
	trap '$(E2E_COMPOSE) down --volumes --rmi local' EXIT; trap 'exit 130' INT TERM; \
	$(E2E_COMPOSE) up --detach --build --wait || { $(E2E_COMPOSE) logs; exit 1; }; \
	pnpm -C web run e2e $(E2E_ARGS) || { mkdir -p web/playwright-report; \
		$(E2E_COMPOSE) logs > web/playwright-report/mopidy.log; exit 1; }
