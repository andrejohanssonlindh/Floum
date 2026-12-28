# The whole of Floum: the app, and the server that scans sheet music.
FROM node:24-slim AS web
WORKDIR /floum
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY songs ./songs
RUN npm run build

FROM python:3.13-slim
RUN pip install --no-cache-dir uv==0.11.32
WORKDIR /floum/server
COPY server/pyproject.toml server/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project --no-cache
# Downloads homr's models now, so that the first scan doesn't have to.
RUN ORT_DISABLE_TELEMETRY=1 .venv/bin/homr --init > /dev/null 2>&1
COPY server/floum_scan ./floum_scan
COPY --from=web /floum/dist /floum/dist
RUN useradd --create-home floum
USER floum
ENV FLOUM_WEB=/floum/dist PORT=8080
EXPOSE 8080
CMD exec .venv/bin/uvicorn floum_scan.app:app --host 0.0.0.0 --port $PORT
