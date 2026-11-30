FROM node:24-alpine AS runtime
WORKDIR /app
COPY ["6 lab/node-backend/package.json", "./package.json"]
RUN npm install --omit=dev
COPY ["6 lab/node-backend/src", "./src"]
ENV NODE_ENV=production
EXPOSE 3001
CMD ["node", "src/server.js"]
