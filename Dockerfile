# Hero Chronicles - one container: the game server (Node + Hono) serving the
# built web client. Run `git lfs pull` before building, so the image gets the
# real sprite sheets and not LFS pointer files.
#
#   docker build -t hero-chronicles .
#   docker run -p 8787:8787 -e SEED_SALT=<a long random string> -v hc-data:/data hero-chronicles
#
# Then open http://localhost:8787.

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/package-lock.json web/
RUN npm ci --no-audit --no-fund && npm --prefix web ci --no-audit --no-fund
COPY . .
RUN npm --prefix web run build:release

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8787 \
    DATA_DIR=/data
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/src ./src
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/content ./content
COPY --from=build /app/tsconfig.json ./
COPY --from=build /app/web/dist ./web/dist
VOLUME ["/data"]
EXPOSE 8787
# SEED_SALT is required with NODE_ENV=production (src/server/seed-salt.ts).
CMD ["node", "--import", "tsx", "src/server/index.ts"]
