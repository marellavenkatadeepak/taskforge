FROM node:22-slim
WORKDIR /web
ENV NEXT_TELEMETRY_DISABLED=1 API=http://api:8000
COPY package*.json .
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
USER node
CMD ["npm","start"]
