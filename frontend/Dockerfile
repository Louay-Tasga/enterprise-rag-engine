FROM node:24-bookworm-slim AS build
WORKDIR /srv/frontend
COPY package*.json ./
RUN npm ci
COPY . .
ENV BACKEND_URL=http://api:8210 NEXT_TELEMETRY_DISABLED=1
RUN npm run build
FROM node:24-bookworm-slim
WORKDIR /srv/frontend
COPY --from=build --chown=node:node /srv/frontend/.next/standalone ./
COPY --from=build --chown=node:node /srv/frontend/.next/static ./.next/static
USER node
ENV PORT=3210 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
CMD ["node","server.js"]
