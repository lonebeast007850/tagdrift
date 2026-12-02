FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app

# Install lightweight system Chromium for Playwright headless network/CMP inspection
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    ca-certificates \
    fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

# Default port 7860 works natively on Hugging Face Spaces; Fly.io/Render override via PORT=3456
ENV NODE_ENV=production
ENV PORT=7860
ENV CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium
ENV DATABASE_PATH=/app/data/tagdrift.sqlite
ENV MAX_CONCURRENT_BROWSERS=2

COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
RUN mkdir -p /app/data /data && chown -R 1000:1000 /app /data

# Run container as non-root UID 1000 (required by Hugging Face Spaces & security best practices)
USER node

EXPOSE 7860
CMD ["node", "dist/index.js"]
