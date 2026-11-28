# PaperBridge for Zotero

在 Zotero 中文献上点右键，选择「纸渡 · 双语对照阅读」，即可在一个标签中阅读原文和单语中文 PDF。滚动主栏会带动另一栏；副栏可以独立浏览。双击任一栏或点击栏顶按钮可切换主栏。两栏 PDF 正文随 Zotero 的深浅主题同步切换。附件需已下载到本机。此视图适合对照阅读，原生批注可在普通 Zotero 阅读标签中使用。

**0.1.2 公开测试版**面向 Zotero 桌面版 10.x，在 macOS 的 Zotero 10.0.9 验证。Windows 和 Linux 欢迎反馈。[下载插件](https://paperbridge.pianobuddy.site/zotero/) · [反馈问题](https://github.com/sswaccount/PaperBridge-Zotero/issues)

## 安装与更新

从官网下载 XPI，在 Zotero「工具 → 插件」里选择「从文件安装插件」。公测版通过官网下载更新。装过 0.2.0 本地开发包的用户需手动选择公测 XPI，旧包的更新地址仅用于本地开发。

## Agent 访问个人文库

运行 Zotero 并启用插件后，通过 Python 3 和本仓库的本地客户端操作。按标题找到父条目，用附件 key 取得所选原文的路径，完成翻译后逐个附加所需文件。多份 PDF 时先选择对应附件。阅读与这些本地操作无需纸渡账号，向翻译服务提交 PDF 和确认费用另按[纸渡 Agent 指引](https://paperbridge.pianobuddy.site/agent)操作。

```sh
python3 zotero_bridge.py search "论文标题"
python3 zotero_bridge.py resolve ITEM_KEY
python3 zotero_bridge.py attach ITEM_KEY translated.pdf --title "中文译文"
```

默认数据目录为 ~/Zotero，自定义可在子命令前指定 --data-dir。请求和回执通过该资料库的本地文件队列传递。插件使用 Zotero 自带的 PDF.js 和附件接口。

## 构建

在仓库目录运行 `python3 build.py`。dist/ 内会生成版本化 XPI 与含 SHA-256 的 updates.json。许可证见 [LICENSE](LICENSE)。
