# ── Stage 1: install all dependencies (needed for build) ─────────────────────
FROM node:22-alpine AS deps
ENV CI=true
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ── Stage 2: compile ──────────────────────────────────────────────────────────
FROM node:22-alpine AS builder
ENV CI=true
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ── Stage 3: production dependencies only ────────────────────────────────────
FROM node:22-alpine AS prod-deps
ENV CI=true
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ── Stage 4: lean runtime image ───────────────────────────────────────────────
FROM node:22-alpine AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
EXPOSE 3000
CMD ["node", "dist/main.js"]
