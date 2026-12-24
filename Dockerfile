FROM --platform=$BUILDPLATFORM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.31-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8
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
COPY --chmod=755 docker/15-locales.envsh /docker-entrypoint.d/15-locales.envsh
COPY --chmod=755 docker/40-report-build.sh /docker-entrypoint.d/40-report-build.sh
COPY docker/default.conf.template /etc/nginx/templates/default.conf.template
COPY docker/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
