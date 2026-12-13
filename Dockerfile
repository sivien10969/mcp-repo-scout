FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY src ./src

RUN mkdir -p /workspace && chown node:node /workspace

USER node

# The repository to expose read-only is expected to be mounted at /workspace:
#   docker build -t mcp-repo-scout .
#   docker run --rm -i -v "$PWD:/workspace:ro" mcp-repo-scout
ENTRYPOINT ["node", "src/cli.js"]
CMD ["--root=/workspace"]
