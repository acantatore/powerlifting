FROM node:24-alpine
WORKDIR /opt/barra
COPY hevy-server/package*.json ./hevy-server/
RUN npm ci --prefix hevy-server --omit=dev --ignore-scripts --no-audit --no-fund
COPY hevy-server/*.js ./hevy-server/
COPY barra-vbt/ ./barra-vbt/
ENV NODE_ENV=production BARRA_HOST=0.0.0.0 PORT=8080
USER node
EXPOSE 8080
CMD ["node","hevy-server/server.js"]
