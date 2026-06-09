# node:20-slim (Debian) is used instead of alpine because sharp's prebuilt
# binaries are most reliable on glibc — fewer surprises when you build/push.
FROM node:20-slim

WORKDIR /app

# Fonts for the SVG text watermark. Without these, sharp renders text as
# missing-glyph boxes (the slim image ships no fonts at all).
RUN apt-get update \
  && apt-get install -y --no-install-recommends fonts-dejavu-core fontconfig \
  && rm -rf /var/lib/apt/lists/*

# Install production deps first so this layer caches when only src/ changes.
COPY package*.json ./
RUN npm install --omit=dev

COPY src ./src

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

# Basic container healthcheck (used by Docker / ECS).
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://localhost:'+ (process.env.PORT||8080) +'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/index.js"]
