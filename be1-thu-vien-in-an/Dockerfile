# BE 1 – Thư viện lõi và In ấn
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# LibreOffice để chuyển Word sang PDF (bỏ dòng này nếu dùng dịch vụ chuyển đổi riêng)
RUN apk add --no-cache libreoffice ttf-dejavu
ENV SOFFICE_BIN=/usr/bin/soffice
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
EXPOSE 3001
# Chạy migration rồi khởi động
CMD ["sh", "-c", "node dist/scripts/migrate.js && node dist/src/main.js"]
