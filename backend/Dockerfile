# Backend Node (API comptes + progression). Contexte de build = racine du dépôt.

# --- Dépendances (outils natifs pour bcrypt si aucun binaire précompilé) ---
FROM node:24.22.1-alpine AS dependencies
WORKDIR /app
RUN apk add --no-cache python3 make g++ openssl
COPY backend/package*.json ./
COPY backend/scripts ./scripts
COPY backend/prisma ./prisma
# postinstall : moteurs Prisma (musl) + `prisma generate` → src/generated/client
RUN npm ci && npm cache clean --force

# --- Build TypeScript ; le client Prisma généré est copié à côté du JS ---
FROM dependencies AS builder
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npx tsc && cp -R src/generated dist/generated

FROM dependencies AS production-dependencies
RUN npm prune --omit=dev && npm cache clean --force

# --- Image finale ---
FROM node:24.22.1-alpine
RUN rm -rf /usr/local/lib/node_modules/npm /opt/yarn-* \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && apk upgrade --no-cache && apk add --no-cache openssl \
 && addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001 -G nodejs
WORKDIR /app
ENV NODE_ENV=production PORT=8000 DATABASE_URL=file:/app/data/app.db BACKUP_DIR=/app/data/backups

COPY --chown=nodejs:nodejs --chmod=0444 backend/package.json ./
COPY --from=production-dependencies /app/node_modules ./node_modules
# Schéma + migrations SQLite rangées là où `prisma migrate deploy` les attend.
COPY backend/prisma/schema.prisma ./prisma/schema.prisma
COPY backend/prisma/migrations/sqlite ./prisma/migrations
COPY --from=builder /app/dist ./dist
# Le moteur Prisma généré (musl) est chargé depuis dist/generated/client.
COPY backend/scripts/admin-recover.cjs ./scripts/admin-recover.cjs
COPY --chmod=0555 backend/docker-entrypoint.sh ./

# Volume de données : appartient à 1001 (fsGroup 1001 côté k8s).
RUN mkdir -p /app/data && chown nodejs:nodejs /app/data && chmod 700 /app/data
USER nodejs
EXPOSE 8000
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "dist/index.js"]
