# Audio Comparer

Audio Comparer 是一个基于 Electron、Vue 3、TypeScript 和 Ant Design Vue 的桌面音频集合对比工具。

## 功能

- 运行时扫描一个用户选择的资源目录
- 每个直属子文件夹作为一个音频集合
- 按不含扩展名的文件名合并为并集
- 总览卡片、逐项选择、悬停播放和弹窗选择
- 选择、排序、物品映射等状态持久化
- 支持导出到日期目录或直接导出到指定文件夹
- 导出进度、日志、完成通知和打开目录
- 可选查询 POE Currency 通货参考价格

## 目录约定

资源根目录应包含多个直属集合目录，例如：

```text
resources/
├── 集合A/
│   └── 暗影呼唤.mp3
├── 集合B/
│   └── 暗影呼唤.wav
└── 集合C/
    └── 暗影呼唤.ogg
```

应用会按文件名（忽略扩展名）建立并集。支持的音频扩展名包括：
`mp3`、`wav`、`ogg`、`flac`、`m4a`、`aac`、`opus`、`webm`。

资源目录和输出目录都可在应用内手动选择。选择及其他应用状态保存在 Electron 用户数据目录，不由仓库管理。

## 开发

需要 Node.js、pnpm 和已安装的 Electron。

```powershell
pnpm install
pnpm dev
```

## 类型检查与构建

```powershell
pnpm exec vue-tsc --noEmit
pnpm exec vite build
```

## 打包

```powershell
pnpm exec electron-builder --win --dir
```

打包产物默认输出到 `release/<version>/win-unpacked`。

## 技术栈

- Electron
- Vue 3
- TypeScript
- Vite
- Ant Design Vue
- pnpm

## 注意

- 不要提交 `node_modules`、构建产物、打包产物或本机资源数据。
- 资源根目录、输出目录、选择和排序会因本机用户数据而不同。
- 当前应用的图标和应用名称由项目配置及 `src/assets/icon.png` 管理。
