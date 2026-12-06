FROM --platform=$BUILDPLATFORM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.30-alpine@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3
# fills NGINX_LOCAL_RESOLVERS from /etc/resolv.conf for the template's resolver
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
# the build the backend shows on its dashboard; sent only upstream, never to the browser
ARG BUILD_TAG=""
ARG BUILD_COMMIT=""
ARG BUILD_BRANCH=""
ARG BUILD_TIME=""
ENV CABINET_BUILD_TAG=${BUILD_TAG} \
    CABINET_BUILD_COMMIT=${BUILD_COMMIT} \
    CABINET_BUILD_BRANCH=${BUILD_BRANCH} \
    CABINET_BUILD_TIME=${BUILD_TIME}
COPY --chmod=755 docker/10-require-env.sh /docker-entrypoint.d/10-require-env.sh
COPY docker/default.conf.template /etc/nginx/templates/default.conf.template
COPY docker/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
