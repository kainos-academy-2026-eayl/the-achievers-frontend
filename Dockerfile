# Runs on the builder's own architecture: the bundle is platform-independent and
# the native TypeScript/esbuild binaries crash under QEMU emulation.
FROM --platform=$BUILDPLATFORM node:22-alpine3.24 AS build

WORKDIR /app

COPY package*.json .npmrc ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-alpine3.24 AS deps

WORKDIR /app

COPY package*.json .npmrc ./
RUN npm ci --omit=dev

# The final image has no npm, so the bundled npm packages are not shipped.
FROM alpine:3.24 AS runtime

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3002

COPY --from=deps /usr/local/bin/node /usr/local/bin/node
COPY --from=deps /usr/lib/libstdc++.so.6* /usr/lib/libgcc_s.so.1 /usr/lib/

RUN apk upgrade --no-cache && addgroup -S -g 1000 node && adduser -S -u 1000 -G node -H -s /sbin/nologin node

COPY --chown=node:node package.json ./
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node public ./public
COPY --chown=node:node views ./views

EXPOSE 3002

USER node

CMD ["node", "dist/index.js"]
