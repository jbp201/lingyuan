FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY --chown=node:node data.mjs server.mjs ./
USER node
EXPOSE 8732
HEALTHCHECK --interval=30s --timeout=4s --start-period=5s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:8732/lingyuan/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
