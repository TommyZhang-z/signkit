FROM node:24-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
COPY scripts/pdf-assets.mjs scripts/
RUN npm ci --no-audit --no-fund
COPY . .
ARG APP_URL=http://localhost:3000
ENV APP_URL=$APP_URL
RUN npm run build && chown -R node:node /app/.next /app/convex
USER node
EXPOSE 3000
CMD ["npm","start"]
