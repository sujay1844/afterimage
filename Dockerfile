FROM node:26-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.29.0
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY scripts scripts
COPY src src
RUN pnpm -s build

# The server has no dependencies.
FROM node:26-slim
WORKDIR /app
COPY package.json ./
COPY src src
COPY --from=build /app/dist dist
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATA_DIR=/data
EXPOSE 8080
CMD ["node", "src/server/main.ts"]
