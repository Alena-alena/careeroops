# The Python AI service. Built from its own folder:
#   docker build services/ai
FROM python:3.14-slim
COPY --from=ghcr.io/astral-sh/uv:0.11.16 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
# Dependencies first, so a code change doesn't reinstall them
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --locked --no-dev --no-install-project
COPY src src
COPY README.md ./
RUN uv sync --locked --no-dev
# Reachable from the API container, not only from inside this one
ENV AI_HOST=0.0.0.0 AI_PORT=8000
EXPOSE 8000
CMD ["/app/.venv/bin/careeroops-ai"]
