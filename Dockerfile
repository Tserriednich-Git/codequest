FROM node:24-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM dependencies AS runner
COPY app ./app
COPY service/queue.mjs service/runner.mjs ./service/
USER node
CMD ["node","--max-old-space-size=64","service/runner.mjs"]

FROM dependencies AS web
COPY app ./app
COPY service ./service
COPY public ./public
USER node
EXPOSE 4171
CMD ["node","service/server.mjs"]
