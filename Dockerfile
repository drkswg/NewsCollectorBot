FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm i --omit=dev

COPY src ./src

ENV NODE_ENV=production

# API_ID, API_HASH, SESSION (or PHONE_NUMBER for interactive login), BOT_TOKEN, MONGODB_URI
CMD ["node", "src/index.js"]

