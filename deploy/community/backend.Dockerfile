FROM node:22-alpine
WORKDIR /app
COPY express-project/package*.json ./
RUN npm ci --omit=dev
COPY express-project/ ./
COPY doc/ /doc/
RUN mkdir -p uploads && chown -R node:node /app
USER node
EXPOSE 3001
CMD ["node", "niuren-publication-start.cjs"]
