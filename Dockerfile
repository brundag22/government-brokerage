FROM node:22-slim

WORKDIR /app

# Install dependencies first for better layer caching.
COPY package*.json ./
RUN npm ci

# Build the live frontend into docs/; persistent application data is mounted separately.
COPY . .
ENV VITE_DEMO_MODE=false
RUN npm run build

# These directories are mount points in deployment; configure the volume as writable.
RUN mkdir -p /var/data/uploads /var/data/backups

ENV NODE_ENV=production \
    PORT=5000 \
    DB_PATH=/var/data/govbridge.sqlite \
    UPLOAD_DIR=/var/data/uploads \
    BACKUP_DIR=/var/data/backups \
    BACKUP_KEEP=14 \
    TRUST_PROXY=0

# Set APP_URL (HTTPS) and SETUP_TOKEN at runtime. Supply JWT_SECRET at runtime too.
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "start"]
