# xiaoliuren-reading

小六壬公开资料站与受保护版排盘应用发布仓库，由 Cloudflare Pages 发布 `public/`。

本仓库还包含 `/api/deepseek` Pages Function。免费额度直接通过 Pages D1 binding 保存和协调，不需要单独部署 Worker。项目方 DeepSeek Key 只在 Pages Secret 保存。

## Android 下载计数

版本化 APK 仍由静态资产服务响应。发布页只累计官网无分段的 APK `GET 200` 请求，`GET /api/android-downloads` 返回 `count` 和北京时间的 `since`。复用已有 `QUOTA_DB`，首次合格下载自动建立独立表 `apk_download_totals`，只存累计数与起算日。静态下载不等待计数，额度表无需变更。

生产域名 `x6ren.cn` 和 `www.x6ren.cn` 默认启用。需要停用时将 Pages 文本变量 `APK_DOWNLOAD_STATS_ENABLED` 设为 `false` 后重新部署。本地或 Preview 验证时，绑定隔离的 D1，再设 `APK_DOWNLOAD_STATS_PREVIEW=true`。计数和下载接口不需要模型 Key。

本地回归命令为 `node --test tests/apk-downloads.test.mjs`。

## Cloudflare 配置

免费额度涉及用户、IP 与全站三层计数。Workers KV 不适合并发原子计数，因此本项目改用 Cloudflare D1。Pages Function 将多层额度预占写入同一 D1 `batch()` 事务，并由 SQL 触发器守住限额；失败、空回答时通过带幂等 reservation 的事务退款。

1. 在 Cloudflare Dashboard 创建 D1 数据库（建议名称 `xiaoliuren-free-quota`），然后打开该数据库的 SQL Console/Query，把本仓库 `quota/schema.sql` 全文粘贴并执行一次。无需部署 Worker，也无需在本步骤安装 Wrangler。

2. 在 Cloudflare Dashboard 打开 Pages 项目 → Settings → Bindings → Add → D1 database：

   - Variable name：`QUOTA_DB`
   - D1 database：选择 `xiaoliuren-free-quota`

   Production 必须绑定；需要 Preview 时也绑定，然后重新部署 Pages。

3. 在 Pages 项目的 Production 和 Preview 环境分别配置：

   - `DEEPSEEK_API_KEY`：项目方模型 Key，类型选择 Secret。
   - `FREE_QUOTA_ENABLED`：可选，默认关闭；设为 `true` 或 `1` 后启用。
   - `IP_SALT`：建议设置为随机 Secret，用于 HMAC 哈希 IP。
   - `TIAN_CHOU_CODE`：**已由维护者删除**（2026-10）。删除后「玑衡添筹令」线上不再出现；代码分支仍在，默认不启用。
   - `TEST_QUOTA_CODE`：旧配置名兼容项；当前未设置。

   可选限额：`FREE_USER_LIMIT` 默认 10，`FREE_IP_LIMIT` 默认 10，`FREE_GLOBAL_LIMIT` 默认 300。其他配置：`ALLOWED_ORIGINS`、`ALLOWED_MODELS`、`DEEPSEEK_BASE_URL`。

旧的 `QUOTA_KV` 不再用于额度读写；确认 D1 链路工作正常后再移除。D1 不会自动导入旧 KV 当天的计数，因此首次切换当天会在新数据库中重新计数，部署前请把这一点纳入切换安排。

## 额度规则与并发行为

- 每个本机身份每天 10 次；每个网络每天 10 次（IPv4 按完整地址，IPv6 归并 `/64`）；全站每天 300 次。以上为代码兜底默认值，**线上以环境配置为准（当前每身份 5 次/天、每网络 5 次/天）**；按 UTC+8 自然日重置。
- 「玑衡添筹令」**已下线**（服务端 Secret 已删除）；代码仍保留兑换分支但默认不启用。原规则为每个本机身份和 IP 每天最多兑换 3 次、每次增加 5 次，同一网络当天累计 3 次无效尝试后暂停兑换；兑换不调用模型。
- 同一天用户/IP/全站预占进入同一 D1 事务；任一触发器拒绝时整批回滚。reservation ID 保证提交或退款幂等，避免并发超发及重复退款。
- 上游失败、无效 JSON、空回答，或流式结束前没有回答内容时，退回本站免费次数。有可见回答后提交扣额。
- 退回的是本站免费额度。若模型服务商已处理请求，是否收取模型费用仍由服务商计费规则决定。
- 配额及 reservation 数据保留 45 天后由 Pages 请求触发清理；代理不记录问念、排盘摘要或模型输出，IP 以 HMAC 哈希后存储。

## 本地测试

运行纯模拟测试，不会调用真实模型：

```powershell
node tests/deepseek.test.mjs
```

若需运行本地 Pages Functions，先将 `<D1_DATABASE_ID>` 替换为 Cloudflare D1 数据库 ID。Wrangler 默认使用本地模拟数据，不会连接远程 D1：

```powershell
Copy-Item wrangler.local.toml.example wrangler.local.toml
# 编辑 wrangler.local.toml，将占位符替换为 D1 数据库 ID
npx --yes wrangler@latest d1 execute xiaoliuren-free-quota --local --config wrangler.local.toml --file=quota/schema.sql
```

环境变量与线上 Dashboard「Variables and secrets」一一对应，通过 `.dev.vars` 配置（已被 gitignore，不会提交）：

```powershell
Copy-Item .dev.vars.example .dev.vars
# 编辑 .dev.vars：填入 DEEPSEEK_API_KEY（本地建议用隔离测试 Key），并核对额度参数
npx --yes wrangler@latest pages dev --config wrangler.local.toml
```

`.dev.vars` 需覆盖的线上参数：`DEEPSEEK_API_KEY`（Secret）、`FREE_QUOTA_ENABLED=true`（总开关）、`FREE_USER_LIMIT` / `FREE_IP_LIMIT` / `FREE_GLOBAL_LIMIT`（额度三参数，不配则回落代码默认 10/10/300，与线上不一致）、`ALLOWED_ORIGINS`（本地必须放行 `http://localhost:8788`，否则浏览器请求因 Origin 校验被 403）。

启动后可验证额度链路（返回 `{"available":true,"limit":5,...}` 即与线上额度一致）：

```powershell
curl -H "X-Client-Id: localtest01" http://localhost:8788/api/deepseek
```

`wrangler.local.toml` 会将 Pages Functions 连接到本机模拟 D1，不会连接生产数据库。`.dev.vars` 中 `sk-xxxxxxxx` 仅为占位值；若要本地调用真实模型，需自行提供隔离的测试 Key，不要写入仓库。

## 维护边界

- `public/` 由主项目 `D:\code\xiaoliuren\release/` 单向同步得出，不要在这里直接改页面。
- `functions/` 与 `quota/schema.sql` 是资料站独立的 Pages/D1 后端代码，不随 `public/` 同步，也不进入主项目静态发布包。
- Pages+D1 部署步骤、无模型状态检查及验收清单见 [`docs/Cloudflare-Pages免费额度部署与验收.md`](docs/Cloudflare-Pages免费额度部署与验收.md)。


## Android App 免费接口兼容（2026-11-27，本地候选）

App来源固定为`https://localhost`，无自备Key时使用`https://x6ren.cn/api/deepseek`；不是跳转网站。`functions/api/_middleware.js`仅对该路径处理OPTIONS、精确Origin、额度头暴露及错误/SSE响应，不改D1、模型、额度、退款和Secret。新增来源不是身份认证，原额度规则继续生效。

如果Dashboard已显式配置`ALLOWED_ORIGINS`，需保留原条目并追加`,https://localhost`，不要改为星号；未配置时采用代码默认名单。无Cookie/Authorization跨源依赖，不启用Allow-Credentials。只部署前端或只改环境变量都不足以修复旧服务端405预检；需要本次Function与middleware一起部署，部署另行确认。

本地检查：`node tests/deepseek.test.mjs`及`node tests/cors.test.mjs`（纯模拟，不调用模型）。上线后先以OPTIONS确认204/精确Origin/允许Content-Type与X-Client-Id，再以合成Client-Id做GET确认额度头可读；模型POST需另有明确测试授权和预算。本批没有推送/部署或修改Dashboard。


接口契约与逐步上线检查已收束：见[Android App接口部署与验收](docs/Android-App接口部署与验收.md)，含只读探针与真实本机浏览器跨源回归；不需要为本批服务端补丁重编译APK。
