FROM node:20-alpine

WORKDIR /app

# Install FFmpeg
RUN apk add --no-cache ffmpeg

# Copy package files
COPY package*.json ./
COPY ../../shared/prisma ./prisma

# Install dependencies (including devDependencies for typescript)
RUN npm ci

# Copy source code
COPY . .

# Build
RUN npm run build

# Remove devDependencies
RUN npm prune --production

# Generate Prisma Client
RUN npx prisma generate

# Start the application
CMD ["node", "dist/index.js"]
