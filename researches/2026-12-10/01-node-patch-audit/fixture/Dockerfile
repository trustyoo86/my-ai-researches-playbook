FROM node:20-alpine AS build
WORKDIR /app
FROM node:26.14.0-slim
COPY --from=build /app /app
