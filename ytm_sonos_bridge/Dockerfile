FROM ghcr.io/home-assistant/base:3.22
RUN apk add --no-cache nodejs npm
WORKDIR /app
COPY package.json /app/
RUN npm install --omit=dev
COPY bridge.mjs patch-yt.mjs /app/
RUN node /app/patch-yt.mjs
ENTRYPOINT ["node", "/app/bridge.mjs"]
