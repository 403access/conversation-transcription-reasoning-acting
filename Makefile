.DEFAULT_GOAL := help

.PHONY: help setup models models-gemma dev dev-core dev-dashboard dev-docs dev-site test test-py test-e2e build lint format clean docker-up docker-up-ollama docker-down docker-logs docker-reset

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

setup: ## Install Node workspaces and the Python environment
	npm install
	uv sync --project services/core --group dev

models: ## Install the optional real STT engine and pull the default LLM
	uv sync --project services/core --group dev --extra stt
	ollama pull llama3.2:3b

models-gemma: ## Pull the Gemma reasoning models used by the gemma profiles
	ollama pull gemma3:4b
	ollama pull gemma3:12b

models-sherpa: ## Download the optional Parakeet TDT v3 model for sherpa-onnx
	uv run --project services/core python services/core/scripts/fetch_parakeet.py

dev: ## Run core API + dashboard together
	$(MAKE) -j2 dev-core dev-dashboard

dev-core: ## Run the FastAPI core with autoreload
	uv run --project services/core uvicorn ctra.main:app --reload --port 8787

dev-dashboard: ## Run the React dashboard on :5173
	npm run dev --workspace @ctra/dashboard

dev-docs: ## Run the Docusaurus docs on :3001
	npm run start --workspace @ctra/docs

dev-site: ## Run the Astro marketing site on :4321
	npm run dev --workspace @ctra/site

test: test-py ## Unit + integration tests
test-py:
	uv run --project services/core pytest

test-e2e: ## Playwright end-to-end suite (mock engines, fake microphone)
	npm run test --workspace @ctra/e2e

build: ## Build dashboard, docs and marketing site
	npm run build

lint: ## Lint Python and typecheck TypeScript
	npm run lint:py
	npm run typecheck

format: ## Format Python sources
	npm run format:py

docker-up: ## Build and start the Docker stack (dashboard on :8090)
	docker compose up --build -d

docker-up-ollama: ## Start the Docker stack with a bundled Ollama and model pull
	docker compose -f docker-compose.yml -f docker-compose.ollama.yml up --build -d

docker-down: ## Stop the Docker stack (keeps data and model volumes)
	docker compose -f docker-compose.yml -f docker-compose.ollama.yml down

docker-logs: ## Follow Docker stack logs
	docker compose logs -f

docker-reset: ## Stop the Docker stack and delete data, model and Ollama volumes
	docker compose -f docker-compose.yml -f docker-compose.ollama.yml down -v

clean: ## Remove build and cache output
	rm -rf apps/dashboard/dist docs/build docs/.docusaurus apps/marketing/dist playwright-report test-results
