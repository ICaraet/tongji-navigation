# KSKBL — tongji.navigation

一个只供本人使用的私人网站索引。原生 HTML + CSS + JavaScript，无框架、无构建步骤，可直接部署到任意静态托管平台。

**线上地址：** https://icaraet.github.io/tongji-navigation/

- 首次访问需要密码，提示词为 `KSKBL`
- 蓝白编辑式视觉，桌面两列紧凑区域，移动端单列
- 首屏大图与长文案已移除，进入后直接看到「私人入口」
- 入口标题、说明、网址、图片均可直接编辑
- 手动排序：拖动卡片，或用卡片右侧 ↑ ↓ 调整顺序
- 所有修改自动保存到当前浏览器
- 侧边文件夹：新建、重命名、删除、按文件夹筛选
- 多选区域加入文件夹 / 移出文件夹
- 支持完整 JSON 备份 / 恢复（含图片与文件夹）
- 入口图片点击跳转，右上角按钮更换图片
- 每排最右侧删除，列表末尾「+」继续添加

---

## 1. 本地预览

直接双击 `index.html` 即可查看大部分功能；更推荐用本地静态服务器，避免浏览器对 `file://` 的限制：

```powershell
# 任选其一
npx serve .
# 或使用 VS Code 的 Live Server
```

然后访问终端给出的本地地址。

> 说明：`crypto.subtle` 在 `file://` 下可能不可用，此时会使用内置的兼容校验；部署到 HTTPS 后自动使用 SHA-256。

---

## 2. 目录结构

```
tongji-navigation/
├── index.html                 # 唯一入口
├── CONTENT.md                 # 内容与交互文档
├── README.md                  # 本文件
├── robots.txt                 # 禁止搜索引擎抓取
├── .nojekyll                  # GitHub Pages 原样发布
└── assets/
    ├── css/
    │   ├── styles.css         # 基础样式 / Gate / Header / 弹窗
    │   └── v2.css             # 紧凑网格 / 文件夹 / 多选
    ├── js/
    │   └── app.js             # 全部逻辑
    ├── fonts/
    │   ├── manrope-latin.woff2
    │   └── OFL.txt
    └── images/
        ├── favicon.svg
        ├── gate-art.svg
        ├── entry-01.svg
        ├── entry-02.svg
        ├── entry-03.svg
        └── entry-04.svg
```

所有静态图片使用相对路径；字体本地加载；无外部 CDN 依赖。Manrope 字体以 SIL Open Font License 1.1 授权，许可全文见 `assets/fonts/OFL.txt`。

---

## 3. 使用说明

### 解锁

输入访问密码（提示词 `KSKBL`），回车进入。解锁状态只在当前标签页会话内有效；点击右上角「锁定」可立即退出。

### 编辑

| 区域 | 操作 |
| --- | --- |
| 入口标题 / 说明 | 直接点击文字编辑，失焦自动保存 |
| 入口图片 | 点击图片打开网址；点击右上角图片按钮更换 |
| 网址 | 在 URL 输入框修改，失焦自动补全 `https://` |
| 新增 | 点击列表末尾「+ 添加新入口」 |
| 删除 | 每排最右侧删除按钮，二次确认后删除 |
| 排序 | 点击「排序」；拖动卡片，或用右侧 ↑ ↓ 调整；点「完成」退出 |
| 备份 | 顶部「备份」或页脚「导出备份」 |

图片会自动压缩为最长边 1400px 的 WebP/JPEG，以降低本机存储占用。

### 文件夹

- **桌面**：页面左侧固定「文件夹」按钮；**手机/平板**：索引标题右侧文件夹图标 + 数量。
- 点击打开左侧抽屉；`全部入口` / `未分类` / 自定义文件夹可筛选。
- 新建、重命名、删除文件夹；删除文件夹不会删除入口，只会回到未分类。
- 点击「选择」进入多选，勾选区域后「加入文件夹」或「移出」。
- 一个区域同一时间只属于一个文件夹。

### 数据存储

- 存储位置：浏览器 `localStorage`，键名 `kskbl.index.v1`
- 不经过服务器，不上传云端
- 换设备、换浏览器、清理站点数据前，请先导出 JSON 备份
- 浏览器通常限制 5MB 左右；图片较多时请留意「备份与恢复」中的占用提示

---

## 4. 部署到 GitHub Pages

### 方式 A：网页上传（无需命令行）

1. 新建一个公开仓库，例如 `tongji-navigation`。
2. 将本文件夹内的**全部内容**上传到仓库根目录（不是上传外层文件夹）。
3. 进入仓库 `Settings → Pages`。
4. `Build and deployment` 选择 `Deploy from a branch`，分支选 `main`，目录选 `/ (root)`。
5. 保存后等待 1–2 分钟，访问 `https://<用户名>.github.io/tongji-navigation/`。

### 方式 B：Git 命令行

```bash
git init
git add .
git commit -m "feat: compact index with folders"
git branch -M main
git remote add origin https://github.com/<用户名>/tongji-navigation.git
git push -u origin main
```

然后在仓库 `Settings → Pages` 中选择 `main` / `/ (root)`。

### 其他平台

本目录可直接拖拽到 Cloudflare Pages、Vercel、Netlify 等静态托管平台，无需构建命令，输出目录为根目录。

---

## 5. 修改密码

密码只以 SHA-256 摘要形式保存在 `assets/js/app.js` 的 `PASSWORD_HASH` 常量中，不存储明文。

修改步骤：

1. 计算新密码大写形式的 SHA-256，例如：

   ```powershell
   node -e "const c=require('crypto'); console.log(c.createHash('sha256').update('NEWPASSWORD').digest('hex'))"
   ```

2. 替换 `PASSWORD_HASH` 的值。
3. 同步修改 `index.html` 中的提示词 `KSKBL` 与 `CONTENT.md` 的说明。
4. 重新部署。

---

## 6. 隐私说明（重要）

这是一个**纯静态站点**。密码验证在前端执行，作用是遮挡界面、避免误入，不是服务器级权限控制。具备前端知识的人仍可能通过开发者工具查看浏览器本机数据或绕过界面。

- 请勿在标题、说明或图片中存放密码、证件、住址等敏感信息。
- GitHub Pages 上的仓库和页面本身是公开可访问的。
- 已通过 `robots.txt` 与 `noindex` 降低被搜索引擎收录的概率，但无法保证完全不收录。
- 如需真正的私密存储，应改用带服务端鉴权的方案（如 Cloudflare Access、Supabase Auth 等）。

---

## 7. 兼容性

- 现代 Chrome / Edge / Safari / Firefox
- 移动端 iOS Safari / Android Chrome
- 使用 `dialog`、`inert`、CSS `clamp()`、`dvh`、CSS Grid 等现代特性
- 不支持 IE

---

## 8. 验收要点

- [x] 首次访问密码验证，错误提示明确
- [x] 首屏大图与长文案已移除
- [x] 桌面两列紧凑区域，四个区域占据旧版一个区域空间
- [x] 缩略图、标题、说明、网址可编辑
- [x] 每排最右侧删除，二次确认
- [x] 列表末尾 + 号持续添加
- [x] 拖动或 ↑ ↓ 手动排序，刷新后保持
- [x] 侧边文件夹按钮可收放
- [x] 文件夹可新建、重命名、删除
- [x] 多选加入 / 移出文件夹
- [x] 按文件夹筛选
- [x] 修改自动保存，刷新不丢失
- [x] JSON 备份与恢复包含文件夹
- [x] 蓝白视觉、移动端单列、320px 无横向溢出
- [x] 无框架、静态图片相对路径
