# Homeward: build the single-file game, then serve it with nginx on :8000
#   docker build -t homeward .
#   docker run --rm -p 8000:8000 homeward    →  http://localhost:8000

FROM node:26.13.1-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
COPY web ./web
COPY tools ./tools
RUN npm run check && npm run build

FROM nginx:1.30.7-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/homeward.html /usr/share/nginx/html/index.html
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8000/healthz || exit 1
