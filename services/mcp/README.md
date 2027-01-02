# 灵元公开资料 MCP 服务

服务以普通用户运行，使用 Node.js 24 内置模块，监听 `0.0.0.0:8092`。从仓库根目录运行测试和构建镜像。

内置目录来自客户端公开的技能名、命令和用途。修改客户端技能后，在装好开发依赖的仓库运行 `node services/mcp/sync-builtins.mjs` 更新 `builtins.json`，核对后重建镜像。生成器仅读取 TypeScript 字面量，用发布公钥验签扩展目录，并检查命令是否重名。镜像里无需安装开发依赖。扩展目录和手册仍从网站目录读取，原子替换后自动刷新。

```sh
node services/mcp/sync-builtins.mjs --check
node --test services/mcp/server.test.mjs
docker build -t lingyuan-public services/mcp
docker run --read-only --cap-drop ALL --security-opt no-new-privileges \
  --mount "type=bind,src=$PWD/site,dst=/public,readonly" lingyuan-public
```

- 将容器放在 HTTPS 网关的私有网络中。仅代理 `POST /mcp`，保留标准 MCP 请求头，移除凭据并关闭请求内容日志。服务接受无 Origin 或 `https://tonkenbyg.com`，不开启 CORS，不创建会话，也不访问外网。
- `GET /healthz` 校验资料，成功时返回技能和章节数量，资料不可用时返回 503。程序只读取 `LINGYUAN_PUBLIC`（默认 `/public`）下的 `skills/catalog.json` 和 `manual.html`。目录按仓库 `src/catalog/signers.json` 的内置 v1 公钥验签。替换文件后，下次读取时刷新索引。也可单独只读挂载技能目录和手册文件，宿主机原子替换单文件挂载时需重新挂载。
- 同一地址支持两种 Streamable HTTP 客户端。使用 [2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning) 可以直接调用 `server/discover` 或 `tools/list`。使用 [2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) 时先发 `initialize`，再发 `notifications/initialized`。服务不分配会话标识，不保持事件流。两种方式都支持列出和调用工具。
- 每次提交一条 JSON-RPC 请求，正文上限 16 KiB。两个工具都只接收必填字符串 `query`，最长 120 字，空格分词，最多返回 6 条。`find_skills` 返回技能名、斜杠命令和用途。`search_manual` 返回章节标题、站内链接和短摘录。

## 其他客户端

在灵元对话中输入 `/mcp`，点「灵元工具服务」即可填入地址。其他支持 Streamable HTTP 的客户端可直接填写 `https://tonkenbyg.com/lingyuan/mcp`。不需要添加密钥或账号。查询只需写关键词，请勿发送工作文件或个人资料。

若使用 [DeepSeek Harness 的 MCP 客户端](https://github.com/deepseek-ai/deepseek-harness/blob/361c7c02f1cdfd9afb63042cbbdf7f909d127754/packages/mcp/mcp-client/README.zh.md)，可在相应的插件列表中添加以下配置。查询结果来自服务器公开资料，不能读取本机对话、操作文件或安装技能。

```yaml
- id: lingyuan-handbook
  name: '@deepseek-ai/dsh-mcp-client'
  config:
    serverName: lingyuan
    transport: streamable-http
    url: https://tonkenbyg.com/lingyuan/mcp
```

## 在 HTTPS 网关后运行

`find_skills` 可同时查询内置技能和市场扩展，结果会标明是否需要安装。`search_manual` 优先定位功能名或常用说法对应的段落，标题和摘录取自当前手册。关键词表只提供查找线索，不生成答案。健康检查返回的 `skills` 是 `builtin` 与 `extensions` 之和。

以下路径指向只含公开资料的网站目录。首次部署时创建内部网络，已有该网络时跳过创建。网关容器名请按实际部署填写。

```sh
export LINGYUAN_SITE=/srv/lingyuan/site
docker network create --internal lingyuan-public-mcp-net
docker compose -p lingyuan-public -f services/mcp/compose.yaml up -d --build
docker compose -p lingyuan-public -f services/mcp/compose.yaml ps
docker network connect lingyuan-public-mcp-net my-nginx
```

等服务健康后，把 [gateway.conf](gateway.conf) 中的 `location` 放在网关对应的 HTTPS `server` 中。用 `nginx -t` 核对，再用 `nginx -s reload` 重载。该配置使用 Docker 内置 DNS，网关重建后需要重新加入网络。也可以在网关的 Compose 文件中声明此外部网络，保留原有网络配置。服务不发布宿主机端口，不接入账号或数据库所在网络。

打开对话，输入 `/mcp`，选择「灵元工具服务」并读取目录。应看到「查找灵元技能」和「查询灵元手册」。用浏览器直接打开端点会返回 405。更新网站后，可重新查询章节，无需重建镜像。
