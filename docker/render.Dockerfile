# Pre-baked render image for Vercel Sandbox (Vercel Container Registry).
# Includes Node.js 24, Playwright Chromium + Linux headless WebGL (Mesa/SwiftShader),
# ffmpeg/ffprobe, compiled dist/render.html, and the Muse render pipeline.
#
# Build & push to VCR:
#   npm run build
#   npm run vcr:build

FROM node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
ENV NODE_ENV=production
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV MUSE_CHROMIUM_SWIFTSHADER=1
ENV MUSE_RENDER_STATIC=1

# System graphics, Mesa/SwiftShader WebGL, fontconfig, and ffmpeg
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
    fonts-noto-cjk \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libegl1 \
    libgbm1 \
    libgl1 \
    libgl1-mesa-dri \
    libgles2 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libx11-6 \
    libx11-xcb1 \
    libxcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /vercel/sandbox

COPY package.json package-lock.json ./
RUN npm ci

# Install full Playwright Chromium binary into /ms-playwright
RUN npx playwright install chromium

# Copy pre-built render.html bundle, engine, server render pipeline, and static UI icons
COPY tsconfig.json vite.config.ts index.html render.html ./
COPY src ./src
COPY server ./server
COPY cli ./cli
COPY assets/figma ./assets/figma

# Build static dist/index.html + dist/render.html inside the image
RUN npm run build

RUN mkdir -p /vercel/sandbox/projects /vercel/sandbox/assets /vercel/sandbox/cache /vercel/sandbox/exports
