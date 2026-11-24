FROM node:22-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY . .
USER node

CMD ["node", "tests/staging/account-deletion-db-preflight.cjs"]
