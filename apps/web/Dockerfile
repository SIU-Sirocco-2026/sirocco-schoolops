# SPDX-License-Identifier: Apache-2.0
FROM node:22.16.0-alpine@sha256:41e4389f3d988d2ed55392df4db1420ad048ae53324a8e2b7c6d19508288107e AS build
RUN npm install --global pnpm@11.25.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY vendor/sirocco-core-*.tgz vendor/
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
RUN pnpm --filter @sirocco/web build
FROM nginx:1.28.0-alpine@sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284
ARG SOURCE_REVISION=unknown
ARG APP_VERSION=dev
LABEL org.opencontainers.image.revision=$SOURCE_REVISION org.opencontainers.image.version=$APP_VERSION
COPY infra/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
