# 安装 billion-context-senpi

## 1. 让用户选择加载方式

如果用户尚未指定模式，先给出下面两个选项，等待用户选择后再执行安装。

- **自动加载 `--auto`**。用 `omo` 启动，OmO 从当前 Agent 目录自动加载插件。
- **按需加载 `--launcher`**。用 `omo-bili` 启动带插件的会话，其余会话仍用 `omo`。

两种模式共用同一套插件与代理配置。切换模式时，从使用同一 Agent 目录和安装前缀的环境重跑安装命令，脚本会移除自己创建的旧入口。

## 2. 安装所选模式

确认机器运行 Linux 或 macOS，且 `node`、`npm`、`omo` 在 `PATH`。建议使用项目 CI 验证的 Node.js 24。

```sh
git clone https://github.com/LYY/billion-context-senpi.git
cd billion-context-senpi
```

只执行与用户选择对应的一行。

```sh
sh ./install.sh --auto
sh ./install.sh --launcher
```

脚本复用 `BILI_SENPI_PACKAGE_ROOT` 指定的 bili 安装，或使用 `~/.local/lib/node_modules/billion-context`。默认位置没有 bili 时，脚本将已验证的 `billion-context@0.1.219` 安装到 `~/.local`。

正常结束时，脚本打印 `Installed` 和入口路径。自动模式的入口在 `omo config agent-dir --json` 返回的目录下，按需模式的入口是 `~/.local/bin/omo-bili`。构建产物保存在 `~/.local/share/billion-context-senpi/`。`BILI_SENPI_INSTALL_PREFIX` 可指定插件的安装前缀。若 `omo-bili` 或 `bili` 命令找不到，可先用 `~/.local/bin/` 下的绝对路径运行。

## 3. 配置并验证

确认用户要经 bili 路由的 Responses provider。只修改该 provider 的 `baseUrl`，保留 `api` 和认证配置。以下示例的原上游是 `https://api.openai.com/v1`。

```json
{
  "baseUrl": "http://127.0.0.1:8787/bili/https://api.openai.com/v1"
}
```

启动代理并保持进程运行。

```sh
BILI_ROLLOUT_EGRESS_PLANE=1 bili start --host 127.0.0.1 --port 8787
```

按所选模式启动 `omo` 或 `omo-bili`，选择已配置的模型并发一次请求。在 bili 面板确认请求和对应的会话。使用其他本地端口时，更新 `baseUrl`，并为 `omo-bili` 设置对应的 `BILLION_CONTEXT_PROXY`。

如果只需要验证安装而无需连接真实上游，可从仓库根目录运行以下命令。把 `auto` 换成 `launcher` 即可验证另一种模式。测试用 Bun、临时 Agent 目录和本地模拟上游。

```sh
npm ci
BILI_OMO_E2E=1 BILI_TEST_INSTALL_MODE=auto npm test
```

## 更新与卸载

更新仓库源码后，用原模式重跑安装脚本。卸载时，按安装模式移除脚本打印的入口。若不再使用插件，可以移除 `~/.local/share/billion-context-senpi/` 下的插件产物。若要恢复直连，把 provider 的 `baseUrl` 改回原上游。
