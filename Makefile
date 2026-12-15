.DEFAULT_GOAL := help

.PHONY: help setup models models-gemma models-qwen models-granite models-piper models-sherpa models-vosk models-cohere dev dev-core dev-dashboard dev-docs dev-site test test-py test-e2e fixtures-asr fixtures-ami fixtures-fleurs fixtures-bulk fixtures-all eval-asr assess assess-runtime assess-ollama assess-asr assess-capacity native-build native-check build lint format clean docker-up docker-up-ollama docker-down docker-logs docker-reset

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

setup: ## Install Node workspaces and the Python environment
	npm install
	uv sync --project services/core --group dev

models: ## Install the optional real STT engine and pull the default LLM
	uv sync --project services/core --group dev --extra stt
	ollama pull llama3.2:3b

models-gemma: ## Pull the Gemma 4 reasoning models used by the gemma profiles
	ollama pull gemma4:e4b
	ollama pull gemma4:12b

models-qwen: ## Pull the Qwen3.5 reasoning models used by the qwen profiles
	ollama pull qwen3.5:2b
	ollama pull qwen3.5:4b
	ollama pull qwen3.5:9b

models-granite: ## Pull the Granite 4.2 reasoning models used by the granite profile
	ollama pull granite4.2:3b
	ollama pull granite4.2:8b

models-piper: ## Download the default German Piper TTS voice (override with PIPER_VOICE=...)
	uv run --project services/core python services/core/scripts/fetch_piper_voice.py $(if $(PIPER_VOICE),$(PIPER_VOICE),de_DE-thorsten-high)

models-sherpa: ## Download the optional Parakeet TDT v3 model for sherpa-onnx
	uv run --project services/core python services/core/scripts/fetch_parakeet.py

models-vosk: ## Download the optional Vosk small English model (pip install vosk)
	uv run --project services/core python services/core/scripts/fetch_vosk.py

models-cohere: ## Download the optional Cohere Transcribe 14-language model (sherpa-onnx)
	uv run --project services/core python services/core/scripts/fetch_cohere.py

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

fixtures-asr: ## Re-cut the accuracy catalog from pinned public media windows
	uv run --project services/core --with yt-dlp --with av --with imageio-ffmpeg python services/core/scripts/fetch_asr_fixtures.py

fixtures-ami: ## Re-cut the modern meeting fixtures from the AMI corpus
	uv run --project services/core python services/core/scripts/fetch_ami_fixtures.py

fixtures-fleurs: ## Re-cut the multilingual read-speech fixtures from FLEURS
	uv run --project services/core python services/core/scripts/fetch_fleurs_fixtures.py

fixtures-bulk: ## Fetch on-demand LibriSpeech, MLS, EdAcc and VoxPopuli audio
	uv run --project services/core --with duckdb --with av python services/core/scripts/fetch_bulk_fixtures.py

fixtures-all: ## Fetch every on-demand audio file for the accuracy catalog
	$(MAKE) fixtures-asr fixtures-ami fixtures-fleurs fixtures-bulk

eval-asr: ## WER and latency over the committed accuracy catalog
	uv run --project services/core python services/core/scripts/eval_asr.py --detail

assess: ## Run the runtime, Ollama, ASR backend and capacity assessments
	$(MAKE) assess-runtime assess-ollama assess-asr assess-capacity

assess-runtime: ## Measure core RSS while N sessions load a real ASR model
	uv run --project services/core python services/core/scripts/assess_runtime_memory.py

assess-ollama: ## Measure Ollama load time, memory and tokens/s for the configured models
	uv run --project services/core python services/core/scripts/assess_ollama.py

assess-asr: ## Compare faster-whisper CPU vs MPS and word-timestamp cost
	uv run --project services/core python services/core/scripts/assess_asr_backend.py

assess-capacity: ## Print audio, memory and disk budgets for a stack
	uv run --project services/core python services/core/scripts/assess_capacity.py

native-build: ## Build the macOS 27+ Apple Speech helper
	swift build -c release --package-path native/ctra-asr

native-check: native-build ## Transcribe a short fixture with the native Apple Speech helper
	native/ctra-asr/.build/release/ctra-asr --file services/core/fixtures/asr/clean-interrogation.wav --locale en-US 2>/dev/null | grep '"final"' | tail -1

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
