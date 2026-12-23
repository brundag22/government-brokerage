FROM node:22-slim

WORKDIR /app

# Install dependencies first for better layer caching
COPY package*.json ./
RUN npm ci

# Copy application source and build live frontend into docs/
COPY . .
ENV VITE_DEMO_MODE=false
RUN npm run build

# Persistent storage directories (mount a volume here in production)
RUN mkdir -p /var/data/uploads /var/data/backups

ENV NODE_ENV=production
ENV PORT=5000
ENV DB_PATH=/var/data/govbridge.sqlite
ENV UPLOAD_DIR=/var/data/uploads
ENV BACKUP_DIR=/var/data/backups

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "start"]
