#!/bin/sh
set -eu
cd "$(dirname "$0")"
docker compose up -d --build --wait --wait-timeout 240
for model in EMBEDDING_MODEL LLM_MODEL; do
  name=$(docker compose exec -T node-backend printenv "$model")
  docker compose exec -T ollama ollama show "$name" >/dev/null 2>&1 ||
    docker compose exec -T ollama ollama pull "$name"
done
docker compose exec -T ollama ollama list
docker compose ps
