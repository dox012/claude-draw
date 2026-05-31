<p align="center">
  <img src="test/icon.png" width="128" alt="claude-draw icon">
</p>

<h1 align="center">claude-draw</h1>

<p align="center"><em>Stroke-level agent — Claude draws on a shared canvas, one tool call per stroke.</em></p>

让 Claude 在共享画布上作画 —— 你也可以同时画。

Claude 拥有三个工具：`draw_stroke`、`view_canvas`、`clear_canvas`。你用同一支铅笔涂鸦或标注，而你画的内容**只有当 Claude 调用 `view_canvas` "看一眼"时才会被它感知** —— 跟真人协作者必须抬头看画一样。撤销和回放完全是前端逻辑，后端保持简洁。

画布固定 800×600 像素，**黑白单色**（黑色墨水 + 白色"橡皮"），不支持填充或彩色。

## 演示视频

<video src="test/msedge_wMypTQbaHW.mp4" controls width="720"></video>

> GitHub 网页端会内联播放 mp4；如果不显示，直接打开 [`test/msedge_wMypTQbaHW.mp4`](test/msedge_wMypTQbaHW.mp4)。
> 想要在 README 顶部得到更稳定的内联预览：把视频拖到 GitHub 的 Issue/PR 编辑框上传，得到 `https://github.com/user-attachments/...` URL 替换上面 `src`。

## 示例画廊

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="test/msedge_oLyh2NONoh.png" alt="临摹初音 Miku 手办"><br>
      <sub><b>临摹初音 Miku 手办</b><br>用户上传 3D 手办照片作为参考，Claude 用 ~40 笔线稿还原表情和发型。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="test/msedge_F2LnmW1P2t.png" alt="克苏鲁螃蟹小怪兽"><br>
      <sub><b>克苏鲁风小怪兽</b><br>红色 3D 模型参考 → 极简线条版本，连小爪子和卡通眼睛都画出来了。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="test/msedge_6SG5pm5AHI.png" alt="角色立绘"><br>
      <sub><b>游戏角色立绘草图</b><br>从立绘参考图提炼出主要轮廓和姿态。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="test/msedge_9CUioyHRp5.png" alt="组合人物 + 文字"><br>
      <sub><b>组合人物 + 在画布上写字</b><br>多个角色一起画 + 文字标题 "P.RISM hhWhh"，演示 Claude 可在画布上写字。</sub>
    </td>
  </tr>
</table>

## 架构（一段话）

**前端**持有画布唯一真实状态（HTML5 Canvas + Zustand stroke 列表）。**后端**对画布无状态 —— 只保留对话历史。一次回合打开一个 SSE 流；Claude 发出 `tool_use` 时，服务器通过 SSE 推送给浏览器并在一个 `Deferred`（用 `tool_use_id` 索引）上等待。浏览器执行工具（画笔画 / 导出 PNG / 清空），把结果 POST 回 `/api/tool-result`，服务器 resolve `Deferred`，让回合循环继续。参考图和系统提示用 `cache_control: { type: 'ephemeral' }` 走 prompt cache。

## 启动

```bash
cp .env.example .env   # 填入 ANTHROPIC_API_KEY，可选 ANTHROPIC_BASE_URL
# 终端 1
cd server && npm install && npm run dev
# 终端 2
cd client && npm install && npm run dev
```

打开 http://localhost:5173

可选环境变量（见 `.env.example`）：
- `ANTHROPIC_API_KEY`（必填）
- `ANTHROPIC_BASE_URL`（可选，自定义 API 端点 / 中转代理）
- `CLAUDE_MODEL`（可选，默认 `claude-opus-4-7`）
- `PORT`（可选，默认 3001）

## 功能

- **聊天 + 实时画布**：右侧聊天面板显示 Claude 的文本流和每次工具调用（带 `view_canvas` 缩略图、`draw_stroke` 的笔数与色板）
- **参考图临摹**：右下角 "Add reference" 上传一张图 → 显示在左栏；首次发送时随 user message 附给 Claude；之后**替换参考图**会被检测到并重新附图（带 "ignore earlier reference" 提示）
- **共享画布**：用户用铅笔工具直接在画布上画 / 注释；Claude 的笔画与用户笔画混在同一历史里
- **粗细调节**：工具栏滑块 1-12px，仅影响用户自己画的笔触；Claude 仍自主选择每笔粗细
- **撤销**：`Ctrl/Cmd+Z`，跨作者 LIFO（仿 Photoshop）
- **回放**：播放 / 暂停 / 0.5×–4× 倍速 / 滚动条擦拭；**笔画内动画**逐点绘制（每笔约 24 帧），笔画间按真实时间间隔 clamp 到 `[30ms, 250ms]` 停顿

## 关键设计决策

- **后端对画布无状态**；只有进行中的 turn 持有 `Map<tool_use_id, Deferred>`
- **撤销跨作者 LIFO**（Photoshop 风格）；按作者分别撤销不在范围内
- **回放按插入顺序**；时间戳只用于步进节奏，不用于排序
- **`draw_stroke` 返回** `{strokeId, bounds, clipped}`；`clipped:true` 让 Claude 知道画出画布，无需再调用 `view_canvas` 也能自我纠正
- **`view_canvas`** 在前端下采样到 768×576 后再 base64 编码，控制 token 消耗
- **单色硬约束**：`draw_stroke` 的 `color` schema 用 `enum: ["#000000", "#ffffff"]`，SDK 层面拒绝其他颜色；前端兜底再做一次亮度 snap

## SSE 协议（简化版）

客户端 → 服务端：
- `POST /api/chat`：`{ conversationId, userText, refImageDataUrl? }` → SSE 响应
- `POST /api/tool-result`：`{ turnId, toolUseId, result }`（按 `toolUseId` 幂等）

服务端 → 客户端 SSE 事件：
- `turn_started` — `{ turnId }`
- `assistant_text_delta` — `{ delta }`
- `tool_use` — `{ toolUseId, name, input }`
- `assistant_done` — `{ stopReason }`
- `turn_done` — `{ turnId }`
- `error` — `{ message }`

## 调试技巧

- **端到端无 UI 回归**：`cd server && npx tsx src/testClient.ts "你的提示"`（自动伪造 view_canvas 用的 PNG，跑完整 turn loop）
- **`req.on('close')` 陷阱**：早期版本用 `req.on('close')` 监听断线，但 Express `express.json()` 解析完 body 后会触发 `req` 流的 close，导致误判 → 已改用 `res.on('close')`
- **代理 SSE 支持检测**：如果用中转代理，必须支持流式响应；用 `curl -N -H "accept: text/event-stream"` 直连代理的 `/v1/messages` 验证

## 不在 v1 范围内

- 多人协作
- 鉴权 / 持久化（服务重启后会话丢失）
- 填充工具、几何形状、图层
- 按作者分别撤销
- 长会话下 `view_canvas` 结果的历史修剪（token 累积）
- 移动端 / 触屏精细优化（基础 pointer events 可用）
