# billion-context-senpi

让 Senpi 和 OmO 加载已有的 billion-context Pi 原生扩展，并为 OpenAI Responses 请求提供稳定的宿主消息 ID，使 bili 能从 egress 账本恢复模型上下文。

## 安装与接入

已验证 OmO 5.1.101（Senpi 2026.12.6）、billion-context 0.1.219，以及安装在 `~/.local` 下的 `bili`。构建需要 Node.js 和 npm，测试还需要 Bun。

```sh
git clone https://github.com/LYY/billion-context-senpi.git
cd billion-context-senpi
npm ci
npm run build
```

在一个终端启动 bili。

```sh
BILI_ROLLOUT_EGRESS_PLANE=1 bili start --host 127.0.0.1 --port 8787
```

在 OmO 的 `models.json` 中设置对应 provider 的 `baseUrl`。例如上游是 `https://api.openai.com/v1`，则在现有配置中使用 `"baseUrl": "http://127.0.0.1:8787/bili/https://api.openai.com/v1"`，并保留原有的 `api: "openai-responses"` 与认证配置。

从项目根目录加载扩展。

```sh
BILLION_CONTEXT_PROXY=http://127.0.0.1:8787 omo -e "$PWD/dist/index.js"
```

扩展默认从 `~/.local/lib/node_modules/billion-context` 加载完整的 bili 安装。其他安装路径通过 `BILI_SENPI_PACKAGE_ROOT` 指定，值为包含 bili `package.json` 的目录。为避免重复注册压缩工具，一个 OmO 会话只加载本适配器。

## 验证与维护

```sh
npm run typecheck
npm test
npm run build
BILI_OMO_E2E=1 npm test
```

端到端测试使用本机 OmO、已安装的 bili 和本地 Responses 模拟上游。它使用独立会话目录和测试凭据，覆盖进程间恢复会话、工具调用及 egress SQLite 账本。可用 `BILI_TEST_OMO` 指定其他 OmO 可执行文件。

首版验收范围是 Responses over HTTP。升级 OmO 或 bili 后，运行端到端测试验证扩展入口、消息身份和工具调用仍然兼容。

## 致谢

本项目使用 [billion-context](https://github.com/ranxianglei/billion-context) 及其 [acp-kernel](https://github.com/ranxianglei/acp-kernel)。Pi 扩展的启动、工具注册和 egress 协议由本机的 billion-context 提供。
