# Project entrypoint. The host-facing targets wrap the container toolchain.
SHELL := /bin/bash
.DEFAULT_GOAL := help

CLI_IMAGE := estebankroh-cli:local
COMPOSE := docker compose -f .docker/compose.yaml
CHECK_TARGETS ?= check-node check-json check-actions check-dockerfile check-markdown check-secrets check-spell check-astro check-build

JSON_DATA ?= $(shell find src/data -maxdepth 1 -type f -name '*.json' 2>/dev/null)
JSON_PATHS ?= $(JSON_DATA) package.json tsconfig.json .cspell/cspell.json
ACTIONS_PATHS ?= $(shell find .github/workflows -maxdepth 1 -type f \( -name '*.yml' -o -name '*.yaml' \) 2>/dev/null)
DOCKERFILE_PATHS ?= $(shell find . -name 'Dockerfile*' -not -path './node_modules/*' 2>/dev/null)
MARKDOWN_PATHS ?= $(shell git ls-files '*.md')
SPELL_PATHS ?= $(filter-out src/components/EstebanSVG.astro package-lock.json,$(shell git ls-files '*.astro' '*.css' '*.js' '*.json' '*.md' '*.ts' '*.yml' '*.yaml' 'Makefile'))

help: ## Show this help.
	@grep -hE '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) \
		| sort \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

dev: ## Run the development server in the app container.
	@$(COMPOSE) up app

down: ## Stop the compose services.
	@$(COMPOSE) down

clean: ## Remove node_modules, dist and .astro, including the root-owned files.
	@if [ -f /.dockerenv ]; then \
		rm -rf node_modules dist .astro; \
	else \
		docker image inspect $(CLI_IMAGE) >/dev/null 2>&1 || { \
			echo "error: $(CLI_IMAGE) is missing; run:"; \
			echo "  docker compose -f .docker/compose.yaml build cli"; \
			exit 1; \
		}; \
		$(COMPOSE) run --rm cli \
			sh -lc 'rm -rf node_modules dist .astro'; \
	fi
	@echo 'removed node_modules dist .astro'

deps: ## Install the npm dependencies if the lockfile is newer.
	@set -eu; \
	if [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then \
		npm ci --no-audit --no-fund; \
	fi

check: ## Run the container-local checks.
	@[ -f /.dockerenv ] || { \
		echo "error: run the checks inside the cli container:"; \
		echo "  docker compose -f .docker/compose.yaml run --rm cli make check"; \
		exit 1; \
	}
	@log="$$(mktemp)"; \
	$(MAKE) --no-print-directory -k $(CHECK_TARGETS) 2>&1 | tee "$$log"; \
	status=$${PIPESTATUS[0]}; \
	if [ "$$status" -ne 0 ]; then \
		echo; echo "error: failed targets:"; \
		grep -oE '\[[^]]*: [a-z0-9-]+\] Error' "$$log" \
			| sed -E 's/.*: ([a-z0-9-]+)\] Error/  - \1/' ; \
		rm -f "$$log"; exit 1; \
	fi; \
	rm -f "$$log"

check-node: ## Check the single Node version declaration.
	@set -eu; \
	command -v node >/dev/null 2>&1 || { echo 'error: node is not installed'; exit 1; }; \
	command -v jq >/dev/null 2>&1 || { echo 'error: jq is not installed'; exit 1; }; \
	test -s .nvmrc || { echo 'error: .nvmrc is missing or empty'; exit 1; }; \
	want="$$(tr -d '[:space:]' < .nvmrc)"; \
	case "$$want" in ''|*[!0-9]*) echo "error: .nvmrc must contain a plain major, got '$$want'"; exit 1 ;; esac; \
	case "$$(node -v)" in "v$$want."*) ;; *) echo "error: node $$(node -v) does not match .nvmrc $$want"; exit 1 ;; esac; \
	test -s .docker/cli/Dockerfile || { echo 'error: .docker/cli/Dockerfile is missing'; exit 1; }; \
	grep -qE "^FROM node:$$want-" .docker/cli/Dockerfile || { echo "error: the cli Dockerfile does not use node:$$want"; exit 1; }; \
	test -s package.json || { echo 'error: package.json is missing'; exit 1; }; \
	jq -e --arg m "$$want" '.engines.node | contains(">=" + $$m)' package.json >/dev/null || { echo "error: package.json engines.node does not contain >=$$want"; exit 1; }; \
	test -s .github/workflows/deploy.yml || { echo 'error: .github/workflows/deploy.yml is missing'; exit 1; }; \
	if grep -q 'node-version:' .github/workflows/deploy.yml; then echo 'error: the workflow pins its own node-version'; exit 1; fi; \
	grep -qF 'docker compose -f .docker/compose.yaml build cli' .github/workflows/deploy.yml || { echo 'error: the workflow does not build the cli image'; exit 1; }; \
	grep -qF 'docker compose -f .docker/compose.yaml run --rm cli make check' .github/workflows/deploy.yml || { echo 'error: the workflow does not run the checks'; exit 1; }; \
	echo "node $$(node -v) matches .nvmrc $$want"

check-json: ## Validate the JSON data and configuration files.
	@set -eu; \
	command -v jq >/dev/null 2>&1 || { echo 'error: jq is not installed'; exit 1; }; \
	test -n "$(strip $(JSON_DATA))" || { echo 'error: no JSON files found in src/data'; exit 1; }; \
	paths='$(JSON_PATHS)'; \
	test -n "$$paths" || { echo 'error: no JSON files to check'; exit 1; }; \
	for f in $$paths; do \
		test -f "$$f" || { echo "error: missing JSON file: $$f"; exit 1; }; \
		jq empty "$$f" || { echo "::error file=$$f::invalid JSON"; exit 1; }; \
	done; \
	echo "checked JSON: $$paths"

check-actions: ## Lint the GitHub Actions workflows.
	@set -eu; \
	command -v actionlint >/dev/null 2>&1 || { echo 'error: actionlint is not installed'; exit 1; }; \
	paths='$(ACTIONS_PATHS)'; \
	test -n "$$paths" || { echo 'error: no workflow files found'; exit 1; }; \
	for f in $$paths; do \
		test -f "$$f" || { echo "error: missing workflow: $$f"; exit 1; }; \
	done; \
	actionlint $$paths; \
	echo "checked workflows: $$paths"

check-dockerfile: ## Lint the Dockerfiles.
	@set -eu; \
	command -v hadolint >/dev/null 2>&1 || { echo 'error: hadolint is not installed'; exit 1; }; \
	paths='$(DOCKERFILE_PATHS)'; \
	test -n "$$paths" || { echo 'error: no Dockerfiles found'; exit 1; }; \
	for f in $$paths; do \
		test -f "$$f" || { echo "error: missing Dockerfile: $$f"; exit 1; }; \
	done; \
	hadolint --failure-threshold error $$paths; \
	echo "checked Dockerfiles: $$paths"

check-markdown: ## Lint the Markdown files.
	@set -eu; \
	command -v markdownlint-cli2 >/dev/null 2>&1 || { echo 'error: markdownlint-cli2 is not installed'; exit 1; }; \
	paths='$(MARKDOWN_PATHS)'; \
	test -n "$$paths" || { echo 'error: no Markdown files found'; exit 1; }; \
	for f in $$paths; do \
		test -f "$$f" || { echo "error: missing Markdown file: $$f"; exit 1; }; \
	done; \
	markdownlint-cli2 --config .markdownlint-cli2.yaml $$paths; \
	echo "checked Markdown: $$paths"

check-secrets: ## Scan the tree for leaked secrets.
	@set -eu; \
	command -v gitleaks >/dev/null 2>&1 || { echo 'error: gitleaks is not installed'; exit 1; }; \
	test -s .gitleaks.toml || { echo 'error: .gitleaks.toml is missing'; exit 1; }; \
	gitleaks dir . --redact --exit-code 1 --config .gitleaks.toml; \
	echo 'secret scan clean'

check-spell: ## Spell-check the project text.
	@set -eu; \
	command -v cspell >/dev/null 2>&1 || { echo 'error: cspell is not installed'; exit 1; }; \
	test -s .cspell/cspell.json || { echo 'error: .cspell/cspell.json is missing'; exit 1; }; \
	paths='$(SPELL_PATHS)'; \
	test -n "$$paths" || { echo 'error: no files to spell-check'; exit 1; }; \
	for f in $$paths; do \
		test -f "$$f" || { echo "error: missing spell-check file: $$f"; exit 1; }; \
	done; \
	echo "spell-checking: $$paths"; \
	cspell --config .cspell/cspell.json --no-progress $$paths

check-astro: deps ## Type-check the Astro project.
	@set -eu; \
	command -v npm >/dev/null 2>&1 || { echo 'error: npm is not installed'; exit 1; }; \
	test -s package.json || { echo 'error: package.json is missing'; exit 1; }; \
	npm run check; \
	echo 'astro check clean'

check-build: deps ## Build the site.
	@set -eu; \
	test -s package.json || { echo 'error: package.json is missing'; exit 1; }; \
	npm run build; \
	dist_bytes="$$(du -sb dist | cut -f1)"; \
	echo "dist: $$dist_bytes bytes"

.PHONY: help dev down clean deps check check-node check-json check-actions check-dockerfile check-markdown check-secrets check-spell check-astro check-build
