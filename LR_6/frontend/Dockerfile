# syntax=docker/dockerfile:1
FROM node:26-alpine AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY index.html vite.config.ts tsconfig.json tsconfig.app.json ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM node:26-alpine AS runtime
WORKDIR /app
RUN mkdir /app/sessions && chown node:node /app/sessions
COPY --from=build /build/dist/analog ./dist/analog
USER node
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
EXPOSE 3000
CMD ["node", "dist/analog/server/index.mjs"]
