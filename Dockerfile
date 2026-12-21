FROM node:22-slim AS base
WORKDIR /app

# Install OpenSSL for Prisma
RUN apt-get update -y && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*

# Install server dependencies
COPY package.json package-lock.json ./
RUN npm ci

# Copy Prisma schema & generate client
COPY prisma ./prisma
RUN DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" npx prisma generate

# Build TypeScript backend
COPY tsconfig.json ./
COPY src ./src
COPY data ./data
RUN npm run build:server

# Build frontend if web/package.json exists
COPY web ./web
RUN if [ -f web/package.json ]; then npm --prefix web ci && npm --prefix web run build; fi

ENV NODE_ENV=production
EXPOSE 3000

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
