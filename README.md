# dsh-autoloop-agent-gui

**中文** · [English](README.en.md)

**把 agent-autoloop 里 Agent 的执行状态画成一间能点的像素办公室。** 谁在执行、谁在排队、谁卡在一张待确认卡片上，扫一眼房间就知道；点角色看它的执行记录和这一轮的时间线，运行中的还能直接停。

![像素办公室与 Agent 详情](screenshots/office.png)

> 这是 [**KKKKhazix/agent-autoloop**](https://github.com/KKKKhazix/agent-autoloop) 在 DeepSeek Harness 上的前端实现。上游刻意「**没有后台界面**」——需要你拍板时把卡片推到飞书、钉钉、企微、Slack、Discord 或桌面通知，想看全局进展就敲一行命令。这个插件把那部分补成图形面板：不改变 agent-autoloop 的任何行为，只是换个角度看同一份状态。

## 它解决什么问题

自动化跑起来之后，状态是散的：有几个在跑、哪一轮排了半小时、那张问我的卡片是谁发的——答案在 Hub 的接口、日志和若干个会话里，挨个看太慢。

这个面板把 Hub 的状态压成一张俯视的房间图：每个 Agent 是一个小人，站在自己的工位附近；头顶泡泡是状态（执行中 ⌨ / 排队中 … / 待确认 ? / 离线 ×），并行跑两轮就显示数字。右侧列表是同一批数据，点谁都落到同一个 Agent 的详情。

## 你能得到什么

- **房间和列表两个入口**：点房间里的小人或右侧列表的条目，选中的是同一个 Agent。前 4 个坐工位，5–19 个散在房间里，再多就按网格排开并允许横向滚动。
- **状态一眼可见**：执行中、排队中、待确认、待命、等待重试、状态未知、正在停止、离线、用量受限。有待确认卡片的角色头顶打 `?`，卡片展开能看全文。
- **处理卡片**：待确认卡片点「处理」后可选选项、输入文字，或一起提交。通知在卡片内直接标记已处理，需要时可先添加说明。
- **两个列表**：右侧默认是 Agent 列表，点「规则列表」切过去。每条规则显示名称、所属 Agent、触发方式（定时或事件类型）和下次运行时间；暂停的规则在这里同样不显示。
- **顶部五个数字**：执行中 / 待确认 / 排队中 / 状态未知 / 今日完成。点数字打开对应清单——待确认列卡片，其余列轮次；今日完成会回翻 Hub 的分页把当天的记录凑齐，每条摘要默认展开，点标题可以收起。
- **执行记录与时间线**：一个 Agent 同时跑几轮时，详情里出现轮次切换条；时间线把这一轮从「进入队列」「接单程序领取任务」「执行开始」到「更新执行会话」连起来。
- **停止执行**：只在有运行中的轮次时出现。确认后仅对弹窗里列出的轮次提交停止请求，调度规则不动；结果按「已提交 / 已跳过 / 未确认」逐条回显。
- **自动刷新**：每 20 秒一次，也能手动刷新。读取失败时保留上一次成功的数据并说明原因，不把界面清空。
- **暂停的规则不显示**：暂停的规则连同它的轮次和卡片一起隐藏；某个 Agent 的规则全暂停时，角色和列表条目也一起消失，恢复后随刷新回来。
- **名牌可以关**：右上角「设置」里切换角色名牌，选择记在当前客户端。

![待确认卡片与执行详情](screenshots/waiting-card.png)

## 需要什么

先有一台跑着 **agent-autoloop** 的机器（`agent-autoloop` 装好后 Hub 默认在本机 `127.0.0.1:3350`）。面板通过本机 Hub 读取状态并提交操作：

- Hub 地址与 owner 密钥来自本机配置 `~/.agent-autoloop/config.json`（`url` 与 `owner`），用 `AGENT_AUTOLOOP_HOME` 可以指到别的配置目录。
- 只支持回环地址：默认 `http://127.0.0.1:3350`，也接受 `localhost` 与 `[::1]`；带用户名、密码、查询串或 hash 的地址会被拒绝。
- 密钥只在宿主侧使用，浏览器拿不到它。
- DSH 0.2.2-rc.5 或以上。

## 工作方式

两个半边：

- **宿主侧**（`index.js`）注册五条只对本机界面开放的路由，用配置里的 owner 密钥去问 Hub，再把响应裁成界面用得上的字段：`/api/autoloop-agent-gui/state`、`timeline?id=`、`completed`、`stop` 与 `answer`（POST）。轮次、卡片按暂停状态过滤；停止请求会先按「属于这个 Agent 且仍在运行」筛一遍，不合格的直接跳过。
- **界面侧**（`client.js`）往 `sidebar.panellist` 和 `main` 两个槽注册，面板是一个 shadow DOM 自定义元素。房间背景和角色精灵都编译进产物里，不发外部请求。

时间线来自 Hub 的 `/v1/runs/:id/why`，插件把其中的状态变更翻译成一行行事件。

## 安装

### 手动安装

```bash
dsh plugin --profile desktop add link:/path/to/dsh-autoloop-agent-gui
```

装好后宿主侧即时生效；界面侧要刷新一次（`⌘R`）或重启 DSH，左侧才会出现入口。

### 从插件市场

被 **dsh-market** 收录后，在 DSH 里 *插件 → 插件市场* 直接安装。

## 从源码构建

仓库里带了可直接使用的 `client.js`。改了 `src/` 才需要重新拼：

```bash
npm run build:client
```

它读 `src/assets.json`（图片资源，已提交）和 `src/` 里的 js/css/html，按占位符替换生成 `client.js`。`assets.json` 由 `scripts/build-assets.py` 生成（Python 3 + Pillow），只换图时才需要。

## 已知限制

- 只支持同机 Hub，跨机器没有。
- 「停止执行」只是提交请求，最终状态以接单程序确认为准。
- Hub 没记这轮的事件，时间线就是空的。
- 界面是中文的，时间固定按北京时间显示。

## 致谢与来源

- 插件使用 Agent AutoLoop Hub 的公开 HTTP API 读取状态和执行时间线，并提交停止请求。[Agent AutoLoop](https://github.com/KKKKhazix/agent-autoloop)
- 插件运行在 DeepSeek Harness 上，使用宿主的插件加载机制和界面插槽。[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)
- DSH 面板的接入参考了 Minggnim-jpg 的插件，尤其是侧栏入口和宿主侧访问 Hub 的方式。[dsh-autoloop](https://github.com/Minggnim-jpg/dsh-autoloop)
- 用像素办公室呈现 Agent 状态的设计受到 Star Office UI 启发。[Star Office UI](https://github.com/ringhyacinth/Star-Office-UI)
- 用角色动作和头顶气泡提示 Agent 活动的交互受到 Pixel Agents 启发。[Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents)

仓库内的办公室背景和角色精灵由本项目使用 AI 单独生成，发布包不包含上述项目的任何美术资源。Star Office UI 的代码是 MIT，但[美术资产禁止商用](https://github.com/ringhyacinth/Star-Office-UI#-美术资产与开源许可)，所以那部分素材不能借用。

## License

MIT
