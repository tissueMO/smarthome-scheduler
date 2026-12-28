FROM node:24-slim AS base
ENV TZ=Asia/Tokyo SCHEDULES_PATH=/data
WORKDIR /app
RUN mkdir /data && chown node:node /app /data
USER node
EXPOSE 3000

FROM base AS development
COPY --chown=node:node package*.json ./
RUN npm ci
COPY --chown=node:node . .
CMD ["npm", "run", "dev"]

FROM development AS build
RUN npm test && npm run lint && npm run typecheck && npm run build

FROM base AS production
COPY --from=build --chown=node:node /app/.output ./.output
CMD ["sh", "-c", "node .output/migrate.cjs && exec node .output/server/index.mjs"]
