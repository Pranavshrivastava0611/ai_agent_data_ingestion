FROM node:18-alpine AS builder

WORKDIR /app

# Copy dependency files and install
COPY package*.json ./
RUN npm ci

# Copy tsconfig and source files
COPY tsconfig.json ./
COPY redis.ts ./
COPY helius_ws.ts ./

# Compile typescript dynamically 
RUN npm run build

# Separate container stage eliminating dev dependency overhead
FROM node:18-alpine

WORKDIR /app

# Copy deps
COPY package*.json ./
RUN npm ci --omit=dev

# Copy compiled source code
COPY --from=builder /app/dist ./dist

# Start command
CMD ["node", "dist/helius_ws.js"]
