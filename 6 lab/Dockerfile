FROM maven:3.9-eclipse-temurin-17 AS java-build
WORKDIR /build
COPY ["6 lab/backend/pom.xml", "./pom.xml"]
COPY ["6 lab/backend/src/main", "./src/main"]
RUN mvn -B -Dmaven.test.skip=true package

FROM eclipse-temurin:17-jre-jammy AS java-backend
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=java-build /build/target/student-management-0.0.1-SNAPSHOT.jar app.jar
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]

FROM node:24-alpine AS nuxt-build
WORKDIR /app
COPY ["6 lab/frontend/package.json", "6 lab/frontend/package-lock.json", "./"]
RUN npm ci --ignore-scripts
COPY ["6 lab/frontend/", "./"]
RUN npm run postinstall && npm run build

FROM node:24-alpine AS nuxt-frontend
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=nuxt-build --chown=node:node /app/.output ./.output
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]

FROM node:24-alpine AS realtime-backend
WORKDIR /app
COPY ["6 lab/node-backend/package.json", "6 lab/node-backend/package-lock.json", "./"]
RUN npm ci --omit=dev
COPY ["6 lab/node-backend/src", "./src"]
ENV NODE_ENV=production
EXPOSE 3001
CMD ["node", "src/server.js"]

FROM nginx:stable-alpine AS gateway
COPY ["6 lab/nginx.conf", "/etc/nginx/conf.d/default.conf"]
EXPOSE 80
