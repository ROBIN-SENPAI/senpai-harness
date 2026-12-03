# @pentest-harness/dsh-client-ui-senpai-findings

[English](README.md) | 中文

Web Settings 中只读的 **Findings** 标签页，展示 Senpai 项目工具包 `.senpai/` 工作区的内容。浏览器插件注册一个本地化的 `settings.section` 贡献，id 为 `senpai-findings`；Settings 外壳负责导航入口与分区外观。它不发起任何 Remote/Typert 调用：组件注入的 `fetchState` 回调对 [`senpai-findings`](../../host/senpai-findings/README.zh.md) 宿主路由执行一次普通的同源 `fetch('/senpai/api/state')`，该路由与应用其余部分共用同一个 `WebServer` 实例。

选中该标签页时挂载组件，并每四秒轮询一次快照。它渲染严重级别卡片（点击可筛选表格）、按严重级别再按 CVSS 排序的发现表格、所选行的详情面板（描述、影响、复现步骤、修复建议、参考链接、带哈希的证据下载链接），以及审计时间线。加载与错误状态仅存在于已挂载的组件内部。

## Model Experience

无，本包只在浏览器 Settings 中可视化一个由 Host 管理的 `.senpai/` 工作区快照，不注册任何模型相关内容。

#### KV Cache effect

无；本包既不组装也不发送任何供应商请求。

## Known Limitations and Deferred Work

- **轮询，非推送**——该标签页按固定间隔轮询；底层 `.senpai/` 文件在两次轮询之间发生变化时，不会订阅实时推送或主动刷新。
- **单一全局工作区**——宿主路由只解析一个 `.senpai/` 工作区（`SENPAI_WORKSPACE` 或服务器的当前工作目录），而非按会话隔离；本包展示的正是该路由所提供的内容。
