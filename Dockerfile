FROM node:20-alpine AS dependencies
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM dependencies AS build
COPY client ./client
RUN npm run build

FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && addgroup -S ignitia && adduser -S ignitia -G ignitia
COPY server ./server
COPY --from=build /app/client/dist ./client/dist
USER ignitia
EXPOSE 3000
CMD ["npm", "start"]
