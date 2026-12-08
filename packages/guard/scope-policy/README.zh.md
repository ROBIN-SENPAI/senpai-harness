# dsh-tool-call-scope-policy

[English](README.md) | 中文

框架级别的交战规则（Rules-of-Engagement）强制执行器：单个 `tools/execute` 环绕分发监听器，当某个已配置的、带目标参数的工具调用的目标超出当前 `.senpai/engagement.json` 范围时，会在该调用**到达已注册的工具主体之前**将其阻止。它是独立的第二层防线，叠加在已桥接的外部 MCP 服务器自身可能已有的范围检查之上——例如 `tools/senpai/mcp-pentest-tools` 自身的 `scope.mjs` 门控——因此即使该外部服务器本身没有范围检查，目标仍会被阻止，这与 RedAmon 硬编码、不可禁用的交战规则阻断设计相匹配——促成本插件的正是这一对比；参见 `docs/senpai.md` 的「Pentest MCP tools」一节。

## 插件（命名空间：`scope-policy`）

它是函数／命名空间插件（`name`／`inject`／`Config`／`apply`），而非服务。它消费 `ctx.tools` 的 `tools/execute` waterfall（瀑布式事件，由 `dsh-tools` 注册表始终提供）。

```yaml
- id: scope-policy
  name: '@pentest-harness/dsh-tool-call-scope-policy'
  config:
    workspace: !!js process.cwd()   # default: process.cwd() — omit when that's already correct
```

### 配置

```ts
interface ScopePolicyConfig {
  workspace?: string        // default: process.cwd()
  rules?: TargetRule[]      // default: DEFAULT_RULES (see below) — a non-default value REPLACES the defaults entirely
}
interface TargetRule {
  tool: string        // exact exec.name, or '*<suffix>' matching by suffix
  argPaths: string[]  // dot paths into exec.arguments, tried in order; first string wins
}
```

`DEFAULT_RULES` 覆盖了 `tools/senpai/mcp-pentest-tools` 中当前三个带目标参数的工具，按后缀匹配，因此无论部署的 `dsh-mcp-client` 配置项如何命名 `serverName`，规则都能生效：

| `tool` | `argPaths` |
|---|---|
| `*__nmap_scan` | `target` |
| `*__nuclei_scan` | `target` |
| `*__metasploit_exploit` | `module_options.RHOSTS`、`module_options.RHOST` |

### 行为

对于 `exec.name` 匹配某条已配置规则的 `tool` 的已分发工具：

1. 按照该规则的 `argPaths`，依次从 `exec.arguments` 中提取目标——第一个持有非空字符串的路径生效。
2. 若 `argPaths` 中没有任何一项是字符串，则原样委托（`next()`）。此插件只阻止它能看到的目标；它不会凭空编造「缺少目标」错误——这属于工具自身 schema 校验的职责（例如 `metasploit_exploit` 自身的服务器内门控已经会直接拒绝缺失的 `RHOSTS`）。
3. 否则，将目标与 `<workspace>/.senpai/engagement.json` 进行比对，重新实现了 `tools/senpai/mcp-pentest-tools/scope.mjs` 的精确算法（精确主机名、`*.domain` 后缀，或 IPv4 CIDR；在没有 engagement、`scope` 为空，或命中 `outOfScope`（即便同时命中 `scope`）时均失败并关闭）。被阻止的判定会立即返回结构化的 `SCOPE_BLOCKED` 结果——绝不会调用 `next()`，因此工具主体（对于已桥接的 MCP 工具而言，即外部进程）永远不会运行。

`exec.name` 未命中任何已配置规则的工具会原样委托——此插件没有统一的默认拒绝；只强制执行已配置的规则。

### 与其他 `tools/execute` 包装层组合

与 `@pentest-harness/dsh-tool-call-timeout-policy` 以及未来任何包装层一样，按 Cordis 注册顺序组合，文档约定相同。注册顺序在此处没有与范围相关的影响（此插件从不重试或重新分发），但更早注册的包装层的截止时间仍会覆盖此插件内部运行的同步范围检查所花费的时间。

## 模型体验

### 条件工具结果

#### 模型看到的内容

此插件不添加提示词或 schema。如果某个已配置的、带目标参数的工具调用被阻止，它会将（从未被分发的）工具主体的结果替换为 `Error: scope guard blocked <tool>: "<host>" is not authorized (<reason>)` 加结构化 `SCOPE_BLOCKED`；否则工具自身的结果原样通过。

#### Token 影响

被允许的调用不会增加 token。被阻止的调用会添加一条被保留的简短错误结果，取代工具主体原本会返回的内容。

#### KV Cache 影响

仅追加；新可见内容位于可复用请求前缀之后，不会使现有 KV Cache 条目失效。

## 已知限制与暂缓事项

- **仅支持 IPv4 CIDR** —— 与 `tools/senpai/mcp-pentest-tools/scope.mjs` 自身记录的限制一致；IPv6 主机或范围条目永远不会匹配 CIDR 条目（失败并关闭，而非绕过）。
- **仅支持后缀匹配，不支持完整通配符** —— `tool` 模式最多支持一个前导 `*`；不支持字符串中间或多重通配符匹配。
- **重复的范围匹配算法** —— `src/scope.ts` 重新实现了 `tools/senpai/mcp-pentest-tools/scope.mjs` 的匹配规则，而非共享同一模块，因为该脚本是独立的 Node ESM 文件，位于本仓库 TypeScript 包依赖图之外（`tools/` 目录不由 `tsc`／`tsdown` 构建）。对范围匹配规则的改动必须手动同步移植到两个文件；这被视为真正独立的第二道强制执行层所付出的代价（纵深防御的全部意义正在于两项检查不共享单一故障点），而非疏漏。
- **没有统一的默认拒绝** —— 只检查匹配已配置 `rule.tool` 的工具；未来桥接的、带有自身目标参数的 MCP 工具，需要自己的 `TargetRule` 条目（或已存在于 `DEFAULT_RULES` 中的匹配 `*` 后缀）才能被此层覆盖。
