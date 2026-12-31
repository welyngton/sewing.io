FROM node:22-slim AS build
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY tsconfig.json /app/
COPY src/sim /app/src/sim
COPY src/net /app/src/net
COPY server/tsconfig.json server/*.ts ./
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/server/package.json ./
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/server/dist ./dist
USER node
EXPOSE 2567
CMD ["node", "dist/index.js"]
