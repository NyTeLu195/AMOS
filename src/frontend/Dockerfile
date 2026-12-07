# AMOS frontend: static build served by Nginx (which also proxies /api and /hubs to the backend).
FROM node:22-alpine AS build
WORKDIR /app
COPY src/frontend/package.json src/frontend/package-lock.json ./
RUN npm ci
COPY src/frontend/ ./
RUN npm run build

FROM nginx:1.27-alpine
# A template: the image's entrypoint substitutes ${NGINX_TRUSTED_PROXY} and writes /etc/nginx/conf.d/default.conf.
ENV NGINX_TRUSTED_PROXY=127.0.0.1/32
COPY deploy/nginx/amos.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
