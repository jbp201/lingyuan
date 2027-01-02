# 灵元公开资料 MCP 服务

服务以普通用户运行，使用 Node.js 24 内置模块，监听 `0.0.0.0:8092`。从仓库根目录运行测试和构建镜像。

```sh
node --test services/mcp/server.test.mjs
docker build -t lingyuan-public services/mcp
docker run --read-only --cap-drop ALL --security-opt no-new-privileges \
  --mount "type=bind,src=$PWD/site,dst=/public,readonly" lingyuan-public
```

- 将容器放在 HTTPS 网关的私有网络中。仅代理 `POST /mcp`，保留标准 MCP 请求头，移除凭据并关闭请求内容日志。服务接受无 Origin 或 `https://tonkenbyg.com`，不开启 CORS，不创建会话，也不访问外网。
- `GET /healthz` 校验资料，成功时返回技能和章节数量，资料不可用时返回 503。程序只读取 `LINGYUAN_PUBLIC`（默认 `/public`）下的 `skills/catalog.json` 和 `manual.html`。目录按仓库 `src/catalog/signers.json` 的内置 v1 公钥验签。替换文件后，下次读取时刷新索引。也可单独只读挂载技能目录和手册文件，宿主机原子替换单文件挂载时需重新挂载。
- 使用 MCP `2026-07-28` Streamable HTTP。每次提交一条 JSON-RPC 请求，正文上限 16 KiB。支持 `server/discover`、`tools/list`、`tools/call`。两个工具都只接收必填字符串 `query`，最长 120 字，空格分词，最多返回 6 条。`find_skills` 返回技能名、斜杠命令和用途。`search_manual` 返回章节标题、站内锚点和短摘录。

## 在 HTTPS 网关后运行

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
