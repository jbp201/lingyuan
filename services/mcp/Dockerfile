FROM node:24-alpine
WORKDIR /app
RUN mkdir -p /public/skills
COPY server.mjs sources.mjs keywords.mjs builtins.json ./
USER node
EXPOSE 8092
HEALTHCHECK --interval=30s --timeout=4s --start-period=5s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:8092/healthz',{redirect:'error'}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
