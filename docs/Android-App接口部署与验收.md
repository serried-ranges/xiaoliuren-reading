# Android App免费接口：部署与验收

本篇维护网站仓操作；接口字段/兼容规则的唯一正文在主项目`docs/02-功能档案/002-提示词与智能解读/06-网站与APK免费API接口契约.md`，004-13和35是之前批次过程/证据。接口仍为`https://x6ren.cn/api/deepseek`，不另建Worker或模型服务器。

## 1. 当前开发与部署的区别

Function支持GET额度、POST解读与OPTIONS预检；APK来源是`https://localhost`，公网请求目标是x6ren.cn。仅同步`public/`或修改静态`_headers`不能发布Function/CORS。只有服务端变化时不用重新生成APK/混淆首页，0.1.1已有客户端配置可继续使用。

本地候选完成不等于已部署。需要当次明确发布授权再Git提交/推送或部署；不把旧405/未部署结论当作日后线上状态，按下面探针重验。

## 2. Cloudflare核对（保持原有数据）

1. Pages项目仍连接此仓库；核对实际生产分支、public输出目录与域名x6ren.cn。`functions/`与`public/`同级，勿只拖入静态目录。
2. 保留`QUOTA_DB`现有D1绑定、`DEEPSEEK_API_KEY`/`IP_SALT` Secret、`FREE_QUOTA_ENABLED`和FREE_USER/IP/GLOBAL_LIMIT；本批不要求重建D1或改每日次数。
3. `ALLOWED_ORIGINS`未配置时默认允许x6ren.cn、www.x6ren.cn及https://localhost；已配置时，保留所有原条目并追加`,https://localhost`。Preview与Production分别核对，不把测试端口或星号加到生产名单。
4. 发布本批`functions/api/deepseek.js`与`functions/api/_middleware.js`；不覆盖无关public文件。Pages部署完成后再验收，不能只看Git推送成功。

## 3. 无模型上线检查

主项目已有纯GET/OPTIONS探针，不需要Key、不调用模型、不扣解读次数：

```powershell
Set-Location D:\code\xiaoliuren
node tools/probe-app-api.mjs --base-url https://x6ren.cn --origin https://localhost
```

成功应为`ok:true`：允许来源预检204/精确Origin/允许Content-Type和X-Client-Id，GET200/available:true/CORS及额度头暴露，伪来源预检403且不放行Origin。剩余为0仍可表示接口就绪，下一次模型调用按真实剩余决定。探针不跟随重定向、不回显原始响应/密钥，无法据它证明模型POST或真机解卦通过。

手工只看预检：

```powershell
curl.exe -i -X OPTIONS https://x6ren.cn/api/deepseek -H "Origin: https://localhost" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type,x-client-id"
```

| 现象 | 优先检查 |
|---|---|
| OPTIONS405 | 新middleware/Function是否真正部署、是否被其他路由接管 |
| 403 | 显式ALLOWED_ORIGINS有没有App来源；不要将https://localhost写成127.0.0.1或带斜杠 |
| 200 HTML | API请求被静态首页/重定向接管；不能当成功 |
| available:false/503 | 原服务开关、D1绑定、Key或服务端异常；保留现有Secret，不贴到日志 |
| 浏览器无法读取配额 | POST和错误响应是否暴露X-Quota-Remaining/X-Quota-Limit；旧预检缓存也需排除 |
| POST 502 `empty_upstream_response` | 上游HTTP成功但没有解读正文。按下节查停止原因和用量 |
| POST 503 `free_unavailable` | 若有`upstreamStatus:401/402/403`，检查服务端Key、余额和权限 |

### 免费解读空正文

代理为开启思考的请求提供8192 tokens的总生成预算，为关闭思考的请求保留2000。客户端明确设置的较低预算仍有效。DeepSeek的思考和正文共用预算，见[官方参数](https://api-docs.deepseek.com/api/create-chat-completion/)。

Cloudflare Pages 日志搜索`[deepseek proxy] upstream returned no answer`。用请求的`rayId`关联，查看`finishReason`、`maxTokens`、`hasReasoning`、`completionTokens`和`reasoningTokens`。`length`且用量接近上限时优先查预算，`content_filter`查内容过滤，`unknown`时不能定因。日志只保留诊断字段。失败后仅在D1退款确认成功时返回`quotaRefunded:true`。用户次数退回与上游计费各自结算。

这次修复只需随发布页仓部署`functions/api/deepseek.js`，已有网页与APK即可使用。部署后先验GET/OPTIONS，再用一条普通合成三盘问念人工发起真实POST，核对返回正式正文和一次扣额。记录停止原因、耗时及状态即可。

## 4. 本地回归

```powershell
Set-Location D:\code\xiaoliuren-reading
node tests/deepseek.test.mjs
node tests/cors.test.mjs
# 有可用Playwright/Edge环境时运行：
node tests/e2e/cors-browser.mjs
```

最后一项会启三个本机临时HTTP端口，用真实浏览器验证跨源GET/POST/错误/预检拒绝和SSE取消；合成业务响应，不连接模型、远程D1或生产。若当前环境Playwright由主项目或桌面运行时提供，使用该环境的模块加载器运行，不为测试把依赖写入生产public。

## 5. 真实App验收与回滚

探针通过后，手机无Key打开解卦窗口验证次数显示；用户明确确认后再做有预算的模型调用，检查结果保存、失败/停止/额度。真实模型调用须有当次授权和上限；不自动重试POST、不用探针结果替代语义或真机验收。

失败仅撤回本批Function/middleware或Origin追加，不重置D1/全仓、不覆盖用户未提交内容，也不改变App的hostname导致记录空间变化。无Key连接失败时保留问题与盘，自备Key和离线功能继续可用。CORS不是App身份认证，原有三层配额仍是成本边界，APK不保存项目共享Secret。
