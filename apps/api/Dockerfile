FROM node:20-alpine AS base
WORKDIR /app

COPY package.json tsconfig.json ./
RUN npm install

COPY src ./src
COPY migrations ./migrations
RUN npx tsc -p tsconfig.json

EXPOSE 5000
ENV NODE_ENV=production
CMD ["node", "dist/server.js"]
