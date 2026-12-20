# rain-pages

KraHsu 的个人工具、静态页面与作品集合站点（[pages.krahsu.top](https://pages.krahsu.top)）。

视觉与技术栈参考个人博客 `astro-theme-thought-lite` (`dev/hsu_blog`)：

- **框架**：Astro 7（纯静态输出）+ Svelte 5
- **样式**：Tailwind CSS v4 + `@iconify/tailwind4`（Lucide / Simple Icons / FontAwesome Brands）
- **主题**：Catppuccin（默认 Latte / Mocha 跟随系统，带 View Transition 圆形扩散切换动画）
- **字体**：Noto Serif SC / Noto Serif / Maple Mono NF CN / Playwrite MX / The Peak Font Plus
- **规范**：TypeScript strict + Biome 2

## 目录结构

```text
├── public/
│   ├── pages/                # 独立静态 HTML 页面（零构建，原样发布到 /pages/<slug>/）
│   └── works/                # 作品所需的静态数据与下载附件
├── src/
│   ├── components/           # 通用 Svelte / Astro 组件、工具与作品组件
│   ├── data/
│   │   └── catalog.ts        # 所有工具、作品、独立静态页的统一注册清单
│   ├── fonts/                # Google Fonts 镜像/限并发缓存与 ZeoSeven 字体提供器
│   ├── icons/                # 站点 Logo SVG
│   ├── layouts/              # App / Base / ToolLayout / Header / Footer
│   ├── lib/                  # 配置、主题与工具逻辑
│   ├── pages/
│   │   ├── index.astro       # 首页（Slogan + 全部作品/工具检索清单）
│   │   ├── tools/            # 工具页目录（如 /tools/timezone）
│   │   ├── works/            # 作品页目录（如 /works/luv-ae）
│   │   ├── about.astro       # 关于页
│   │   └── 404.astro         # 404 页
│   ├── scripts/              # 首屏防闪烁主题初始化脚本
│   ├── styles/               # 全局样式与 Tailwind 主题 token
│   └── themes/               # Catppuccin & ThoughtLite 主题定义
├── site.config.ts            # 站点元信息与主题配置
└── .github/workflows/deploy.yml
```

## 新增页面方式

### 1. Astro / Svelte 统一风格页面

1. 在 `src/pages/tools/<slug>.astro`（或 `src/pages/works/<slug>.astro`）新建页面，使用 `ToolLayout` 包裹；交互逻辑可拆到 `src/components/tools/` 下的 `.svelte` 组件。
2. 在 `src/data/catalog.ts` 的 `catalog` 数组中登记一条记录（`mode: "astro"`）。

### 2. 独立静态 HTML 页面

1. 将单文件或多文件静态页面放入 `public/pages/<slug>/index.html`。
2. 在 `src/data/catalog.ts` 中登记一条记录（`mode: "static"`，`href: "/pages/<slug>/"`）。

## 常用命令

```bash
pnpm install      # 安装依赖
pnpm dev          # 启动本地开发服务器
pnpm check        # Astro / TypeScript 类型检查
pnpm lint:check   # Biome 格式与 Lint 检查
pnpm format       # Biome 自动格式化
pnpm build        # 构建静态产物到 dist/
pnpm preview      # 本地预览 dist/
```

## 部署

- **GitHub Actions 自动部署**：推送到 `main` 分支后触发 `.github/workflows/deploy.yml`，构建 `dist/` 并通过 SSH `rsync` 同步至服务器。需在仓库 Secrets 中配置：
  - `DEPLOY_KEY`
  - `DEPLOY_HOST`
  - `DEPLOY_USER`
  - `DEPLOY_PATH`
  - `DEPLOY_PORT`（可选，默认 `22222`）
- **本地 SSH 手动部署**：可按实际服务器路径调整 `package.json` 中的 `deploy:ssh` 脚本后执行 `pnpm build && pnpm deploy:ssh`。
