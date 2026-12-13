FROM node:22-bookworm-slim
# Chromium for server-side PDF rendering (puppeteer-core); fonts so PDFs aren't blank boxes
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
ENV LPMS_CHROME_PATH=/usr/bin/chromium
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
EXPOSE 5000
CMD ["npm", "start"]
