FROM node:22-alpine

WORKDIR /app

COPY package*.json .npmrc* ./
RUN npm ci --legacy-peer-deps || npm install --legacy-peer-deps --before=2026-12-01

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["npm", "start"]
