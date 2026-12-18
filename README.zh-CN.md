<div align="center">

# 📍 Pinty

**和朋友一起做的地图。**
标记地点、一起写游记，只看你真正信任的人给出的评分。

[![CI](https://github.com/4mthxmas20/pinty-map-diary/actions/workflows/ci.yml/badge.svg)](https://github.com/4mthxmas20/pinty-map-diary/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![PostGIS](https://img.shields.io/badge/PostgreSQL-PostGIS-4169E1?logo=postgresql&logoColor=white)
![Tests](https://img.shields.io/badge/tests-409_API_%2B_22_e2e-brightgreen)
![Mutation score](https://img.shields.io/badge/mutation_score-91%25-brightgreen)

[**在线演示**](https://pinty-pied.vercel.app) · [功能](#-功能) · [快速开始](#-快速开始) · [架构](#️-架构) · [部署](#️-自己部署) · [English](README.md)

<img src="docs/images/map.jpg" alt="红磡共享地图" width="860">

</div>

---

## ✨ 为什么做 Pinty？

大众点评类网站把所有人的分数混在一起——陌生人、刷分机器人、广告。Pinty 反过来：

> **只有你和你的好友的评分才算数。**

你和朋友一起建地图（例如「红磡觅食」「我的黑名单」），在上面标记地点，并写下到访记录——可以独自写，也可以**和好友共同撰写**。每个地点的评分**只统计你和已接受的好友**；想看更广的意见时，一键切换到所有 Pinty 用户的**匿名公众平均分**。陌生人的单个分数永远不会显示。

## 🚀 功能

| | |
| --- | --- |
| 🗺️ **共享地图** | 私密 / 共享地图，**拥有者 / 编辑者 / 查看者** 三种角色，只能邀请好友。 |
| 📍 **定位服务（LBS）** | 打开地图自动定位并显示蓝点，地点按**离你由近到远**排序并显示距离，可一键**在我的位置添加地点**。服务端 `?near=经度,纬度&radius=米` 用 PostGIS geography 计算真实距离。 |
| 🏪 **商家可点击** | 和 Google 地图一样，点底图上的餐厅、咖啡店、商店、车站等（OpenStreetMap 数据）即可查看名称和类型，并**一键添加到你的地图**，名称和类别自动填好。 |
| 📌 **拖拽标点** | 点击添加、拖动移动；基于视口的 PostGIS `bbox` 查询，返回 GeoJSON。 |
| ✍️ **协作条目** | 邀请好友成为共同作者；并发编辑用**乐观锁**保护（`ETag` / `If-Match` → `412` 并弹出对比窗口），草稿不会丢失。 |
| 🎨 **玩：日记与一起画** | Pinty 分「吃」和「玩」两面。在「玩」里，可以在某个地点写日记——文字、手绘或两者都有——并选择谁能看（仅自己 / 好友 / 地图所有人）；写完就能看到好友在同一地点的日记。也可以开一块**共享画板**一起画：笔迹在手机之间实时同步（Ably），画完保存为共同日记。 |
| 🍽️ **饭局模式** | 和朋友一起吃饭时开一个饭局：每个人在**自己手机上**添加菜品、给菜打分，彼此**实时同步**（Ably 实时推送，没配置时每 3 秒刷新）。点完菜后每人给这家店打一个总分，整顿饭自动保存为**共同到访记录**，附带「菜品 × 每个人」的评分表。 |
| 🌍 **好友 ⇄ 所有人** | 任意地图都能在「仅好友平均分」和「匿名公众平均分」之间切换。公众分统计所有给同一家真实店铺打过分的 Pinty 用户（按 OpenStreetMap 编号，或 50 米内同名匹配）；至少 3 人评分才显示；每个人都可以在设置里退出；切换结果按用户记住。 |
| ⭐ **仅好友评分** | 每位作者单独评分；平均分在 SQL 中先按人平均、再跨人平均，只计算你和好友。 |
| 🔑 **Google 登录** | 一键登录（OAuth 2.0 + PKCE），与用户名密码登录并存；按 Google 账号 ID 关联而非邮箱，防止账号被抢注劫持。 |
| 👥 **好友系统** | 发送 / 接受 / 拒绝 / 取消请求；删除好友不会悄悄把人移出地图。 |
| 🔒 **默认安全** | bcrypt、登录重建会话、`httpOnly` Cookie、仅 JSON 写入防 CSRF、Helmet CSP、限流、参数化 SQL、禁用 `innerHTML`；不可见资源返回 **404**，无权限返回 **403**。 |
| 🪟 **液态玻璃界面** | ins 风紫粉橙渐变配色、白色液态玻璃、底部悬浮导航栏；所有模式切换（吃 ⇄ 玩、好友 ⇄ 所有人、写 ⇄ 画）都在底部的玻璃停靠栏里。桌面端悬浮面板，手机端 iOS 底部抽屉；支持深色模式与「降低透明度」；已检查 320–1440px 各宽度无溢出。 |
| ⚡ **加载快** | 底图与 API 并行加载，地图库只在地图页运行；前端打包压缩成一个 JS 和一个 CSS 文件，按内容哈希命名并缓存一年；评分均值由数据库触发器预先算好，2,009 个地点的地图 146 ms 返回（原来 1,173 ms）。 |
| ♿ **无障碍** | 全键盘操作、360px 移动端布局、CI 中 axe-core 扫描、零控制台错误。 |

<table>
  <tr>
    <td width="50%"><img src="docs/images/map-dark.jpg" alt="深色模式下「玩」模式的地点日记"></td>
    <td width="50%"><img src="docs/images/timeline.jpg" alt="地点时间线"></td>
  </tr>
  <tr>
    <td align="center"><sub>深色模式：「玩」模式下同一地点的日记</sub></td>
    <td align="center"><sub>地点时间线：好友平均分、共同作者、隐藏的陌生人评分</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/phone.jpg" alt="手机端：吃/玩首页、底部切换的地图、日记、画画编辑器"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><sub>手机端：吃/玩首页 · 模式切换在底部的地图 · 日记 · 手绘</sub></td>
  </tr>
</table>

## 🌐 在线演示

**👉 <https://pinty-pied.vercel.app>**

可以用 Google 登录，或任选一个测试账号登录，密码均为 **`Password123!`**。浏览器询问时允许定位，就能看到按距离排序的地点（演示数据在香港红磡一带）。

| 用户 | 试试看 |
| --- | --- |
| `alice` | 「Eating in Hung Hom」的拥有者。打开 **Hung Hom Cooked Food Centre** → 平均分 **4.5**，dave 的评分被隐藏（不是她的好友）。 |
| `bob` | 编辑者。同一地点 → dave 的评分**会**被计入（他是 bob 的好友）。 |
| `carol` | 查看者，只读；有一个发给 dave 的待处理好友请求。 |
| `dave` | 编辑者，只和 bob 是好友。 |

> 演示数据库是公开共享的，请勿填写个人信息。

## ⚡ 快速开始

**环境要求：** Node.js 20+，以及 Docker（或本地 PostgreSQL 16+ 与 PostGIS）。

```bash
git clone https://github.com/4mthxmas20/pinty-map-diary.git
cd pinty-map-diary/source
cp .env.example .env          # 把 SESSION_SECRET 改成一串长随机字符
npm install
docker compose up -d          # 启动 PostGIS（:5432，并创建 pinty_test）
npm run migrate               # 建表
npm run seed                  # 导入演示数据和测试账号
npm run dev                   # → http://localhost:3000
```

<details>
<summary><b>运行测试</b></summary>

```bash
npm run lint
npm test                 # 264 个 API/集成测试，连接真实 PostGIS
npm run test:coverage    # 覆盖率门槛：行 ≥95%，分支 ≥80%
npm run test:e2e         # 16 个 Playwright 测试：M1–M10、键盘、移动端、axe
npm run test:mutation    # Stryker 变异测试，约 15–30 分钟（91%，低于 85% 失败）
```

包含一个 **102 例权限矩阵**（每个接口 × 每种角色）以及并发编辑的竞态测试。详见 [`source/docs/TESTING.md`](source/docs/TESTING.md)。
</details>

## 🏗️ 架构

```
 浏览器（原生 ES Modules + MapLibre GL）
        │  同源 JSON  /api/*
        ▼
 Express 5 ──▶ 校验 ──▶ 登录检查 ──▶ 解析地图角色 ──▶ controller ──▶ service (SQL)
        │                                                               │
        └── express-session（存于 Postgres）                            ▼
                                                          PostgreSQL + PostGIS
```

- **前端无框架**：hash 路由、安全的 DOM 构建器、约 10 个视图。唯一的构建步骤是用 esbuild 把 `client/` 打包压缩成一个 JS 和一个 CSS 文件，放进按内容哈希命名的目录供 CDN 使用（`scripts/buildStatic.js`）。
- **定位查询在 PostGIS 里完成**：在 `geography` 上用 `ST_Distance` / `ST_DWithin` 计算真实米数，与"仅好友平均分"在同一条 SQL 中算出。
- **性能有实测数据**：每个 API 响应都带 `Server-Timing` 头；方法和数据见 [`source/docs/performance.md`](source/docs/performance.md)。
- **统一的权限解析**（`services/permissions.js`），一次查询确定角色。
- **每次启动自动执行迁移**，部署只需 `git push`。

完整 API、权限表与设计决策见 **[`source/README.md`](source/README.md)**。

## ☁️ 自己部署

Pinty 需要一个 Node.js 托管平台 + 一个**带 PostGIS 的托管 Postgres**（[Neon](https://neon.com) 免费版即可）。在线演示运行在 **Vercel + Neon** 上，**无需绑卡**。

<details open>
<summary><b>Vercel + Neon（免费、免绑卡，演示站使用的方式）</b></summary>

1. 在 Neon 创建项目，复制 **pooled（连接池）** 和 **direct（直连）** 两个连接串。
2. `cd source && npx vercel link`，然后在 Production 环境添加变量：

   | 变量 | 值 |
   | --- | --- |
   | `DATABASE_URL` | Neon **pooled** 连接串（`…-pooler…?sslmode=require`） |
   | `DATABASE_URL_UNPOOLED` | Neon **direct** 连接串，构建时用于执行迁移 |
   | `SESSION_SECRET` | 一串长随机字符（`openssl rand -hex 48`） |
   | `NODE_ENV` | `production` |
   | `ABLY_API_KEY` | *可选*：饭局实时同步（[Ably](https://ably.com) 免费版）；不填则每 3 秒刷新 |

3. `npx vercel deploy --prod`。构建时自动迁移；[`source/vercel.json`](source/vercel.json) 让 CDN 托管 `client/` 并加上与 Helmet 相同的安全响应头，`/api/*` 由一个 Serverless 函数运行 Express（[`source/api/index.js`](source/api/index.js)）。
4. 可选导入演示数据：`DATABASE_URL="<direct 连接串>" NODE_ENV=production npm run seed`（仅限空数据库）。

</details>

<details>
<summary><b>Render（Docker）+ Neon</b></summary>

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/4mthxmas20/pinty-map-diary)

读取 [`render.yaml`](render.yaml) 和 `source/Dockerfile`，把 Neon 连接串填入 `DATABASE_URL` 即可；容器启动时自动迁移。注意：Render 即使免费套餐也要求绑卡。

</details>

部署后可用 `BASE_URL=https://你的网址 npm run smoke` 做端到端冒烟测试。

## 🤝 参与贡献

```
main ← release/* ← develop ← feature/* · fix/* · ui/* · docs/* · chore/*
  ↑
hotfix/*
```

- **`main`** 是线上版本；**`develop`** 是日常集成分支。
- 从 `develop` 拉分支，按用途加前缀：`feature/` 新功能、`fix/` 修 bug、`ui/` 界面、`docs/` 文档、`chore/` 配置部署；完成后提 PR 合回 `develop`。
- 发版走 `develop` → `release/vX.Y.Z` → `main` 并打标签；线上紧急问题用从 `main` 拉出的 `hotfix/*`。
- CI（lint、API 测试与覆盖率、端到端、Docker 冒烟）全部通过才能合并。

完整规范见 **[CONTRIBUTING.md](CONTRIBUTING.md)**。

## 🧰 技术栈

**前端：** HTML · CSS · JavaScript · MapLibre GL JS · OpenFreeMap
**后端：** Node.js · Express 5 · express-session · express-validator · Helmet · bcrypt
**数据：** PostgreSQL · PostGIS · node-pg-migrate
**认证：** 会话存于 Postgres · Google 登录（OpenID Connect + PKCE）
**质量：** Jest · Supertest · Playwright · axe-core · Stryker · ESLint · GitHub Actions
**托管：** Vercel · Neon · Docker / Render

## 📄 致谢

地图数据 © [OpenStreetMap](https://www.openstreetmap.org/copyright) 贡献者、[OpenMapTiles](https://openmaptiles.org/)，由 [OpenFreeMap](https://openfreemap.org/) 提供；渲染使用 [MapLibre GL JS](https://maplibre.org/)。第三方许可证见 [`source/README.md`](source/README.md#libraries-and-licences)。

<div align="center"><sub>用 📍 打造，献给总在争论去哪吃的朋友们。</sub></div>
