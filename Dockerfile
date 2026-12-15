# ---------- BUILD STAGE ----------
FROM node:22-alpine AS builder

WORKDIR /app

# Only install deps first (cache friendly)
COPY package*.json ./
RUN npm ci --no-audit --no-fund

# Copy source
COPY . .

# Generate prisma + build
RUN npx prisma generate
RUN npm run build


# ---------- PRODUCTION STAGE ----------
FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production

# Production deps only (includes the prisma CLI for `migrate deploy`)
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# Generated Prisma client, schema and migrations
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts

# Built app and the release step
COPY --from=builder /app/dist ./dist

EXPOSE 5000

CMD ["node", "dist/server.js"]
