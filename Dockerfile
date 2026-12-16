FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json LICENSE gori.config.js ./
COPY packages/core/package.json ./packages/core/package.json
COPY packages/storage/package.json ./packages/storage/package.json
COPY packages/integrations/package.json ./packages/integrations/package.json
COPY packages/integration-kit/package.json ./packages/integration-kit/package.json
COPY packages/chat-notify/package.json ./packages/chat-notify/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY apps/dashboard/package.json ./apps/dashboard/package.json
COPY apps/worker/package.json ./apps/worker/package.json
RUN npm ci --omit=dev --ignore-scripts
COPY packages/core/src ./packages/core/src
COPY packages/integrations/src ./packages/integrations/src
COPY packages/storage/src ./packages/storage/src
COPY packages/storage/migrations ./packages/storage/migrations
# A plugin listed in a mounted gori.config.js imports this package (docs/configuration.md, "Plugins").
COPY packages/chat-notify/src ./packages/chat-notify/src
COPY packages/chat-notify/migrations ./packages/chat-notify/migrations
COPY apps/server/src ./apps/server/src
COPY apps/dashboard/public ./apps/dashboard/public
# The SQLite file lives here; a volume mounted on it takes this owner.
RUN mkdir -p /app/data && chown node:node /app/data
USER node
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "apps/server/src/index.js"]
