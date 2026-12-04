FROM node:26-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server.mjs audit.mjs csv-export.mjs csv-import.mjs ./
USER node
CMD ["node", "server.mjs"]
