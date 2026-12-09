# billion-context-senpi

这个插件通过 [Senpi](https://github.com/code-yeongyu/senpi) 的扩展 API，把 [billion-context](https://github.com/ranxianglei/billion-context) 的 Pi 原生扩展接入 [OmO](https://github.com/code-yeongyu/oh-my-openagent)。它为 OpenAI Responses 请求提供稳定的宿主消息 ID，使 bili 能从 egress 账本恢复模型上下文。

## 安装与接入

安装脚本支持 Linux 和 macOS。选择一种加载方式。

| 安装命令 | 日常启动 | 加载范围 |
| --- | --- | --- |
| `sh ./install.sh --auto` | `omo` | OmO 从当前 Agent 目录自动加载扩展 |
| `sh ./install.sh --launcher` | `omo-bili` | 使用该命令时显式加载扩展 |

手动安装时，克隆本仓库，再按[安装指南](docs/install.md)运行所选命令、启动代理并配置 Responses provider。

交给 Agent 安装时，复制下面的提示词。也可以直接打开 [Agent 安装指南](docs/install.md)。

```text
请阅读以下安装指南：
https://github.com/LYY/billion-context-senpi/blob/main/docs/install.md

向我展示自动加载和按需加载两种模式。如果我还没有明确指定模式，请等我选择，再安装并验证。
```

## 验证与维护

```sh
npm run typecheck
npm test
npm run build
BILI_OMO_E2E=1 npm test
```

端到端测试使用本机 OmO、已安装的 bili 和本地 Responses 模拟上游。它使用独立会话目录和测试凭据，覆盖进程间恢复会话、工具调用及 egress SQLite 账本。可用 `BILI_TEST_OMO` 指定其他 OmO 可执行文件。

通过 `BILI_TEST_INSTALL_MODE=auto` 或 `BILI_TEST_INSTALL_MODE=launcher` 让端到端测试实际执行安装。已验证 OmO 5.1.101（Senpi 2026.12.6）与 billion-context 0.1.219 的 Responses over HTTP 路径。

## 致谢

本项目使用 [billion-context](https://github.com/ranxianglei/billion-context) 及其 [acp-kernel](https://github.com/ranxianglei/acp-kernel)。Pi 扩展的启动、工具注册和 egress 协议由本机的 billion-context 提供。
