# `@pentest-harness/dsh-host-senpai-findings`

[English](README.md) | 中文

针对 Senpai 项目工具包（`tools/senpai/senpai.mjs`）的 `.senpai/` 工作区的只读 Web 路由：一个函数插件，占据 [webserver](../webserver/README.zh.md) 上的两个具名路由，而不是回退席位。`GET /senpai/api/state` 以一个 JSON 快照返回当前项目元数据、发现（findings）数组，以及最近 60 条审计日志条目（最新在前）；文件缺失或无法解析时返回其空回退值（`null` 的 engagement、`[]` 的 findings/audit），而不是报错，因为尚未初始化的项目正是常见的首次运行状态。`GET /senpai/evidence/<name>` 以 `content-disposition: attachment` 头流式传输 `.senpai/evidence/` 中的一个已哈希证据文件；解析到该目录之外、或指向非文件对象的名称一律返回 404。两条路由对非 GET 方法均返回 405。工作区根目录取自 `$SENPAI_WORKSPACE` 或进程的当前工作目录，在每次请求时重新解析——与 `senpai.mjs` 相同的解析方式，因此仪表盘反映的正是 CLI 工具包写入的同一个 `.senpai/`，且无需重启进程即可响应变化后的 `SENPAI_WORKSPACE`。

## Model Experience

无，本包只服务浏览器对项目数据的请求，不涉及任何模型请求。

#### KV Cache effect

无；本包既不组装也不发送任何供应商请求。

## Known Limitations and Deferred Work

- **单一全局工作区，而非按会话隔离**——这些路由为整个 Web 进程读取一个 `.senpai/` 根目录，与工具包自身的默认行为一致；部署若要并行运行多个项目，需要为每个进程而非每个浏览器会话配置独立的 `SENPAI_WORKSPACE`。
- **没有实时推送**——客户端轮询 `/senpai/api/state`；没有 SSE/WS 通道在写入时让客户端失效（不同于客户端栈中其他地方的推送式设置／凭据失效）。
