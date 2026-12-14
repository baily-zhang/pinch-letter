# 指尖情书 · Pinch Letter

[English](README.en.md)

打开摄像头，拇指点一下手指，指尖上的词就弹出来并读给你听。把八个手指上的词连起来，就是一封情书。

- 每根手指的词和特效（唇印、爱心、花海）都能改，双手比心有彩蛋，还有脸部滤镜
- 一个链接就能把情书寄给 TA，对方一根手指一根手指地拆
- 纯静态网页：没有后端，不用构建，手势识别（MediaPipe）在浏览器里跑

## 让你的 agent 帮你部署

把这句话发给 Claude Code、Codex 之类的编程助手：

```text
帮我部署 https://github.com/baily-zhang/pinch-letter
按仓库里的 AGENTS.md 做，部署后把 HTTPS 链接给我
```

## 试一下

需要 Node 20.12 以上，不用装任何依赖：

```bash
git clone https://github.com/baily-zhang/pinch-letter
cd pinch-letter
npm start          # http://localhost:5173
```

- 应用在 `/app/`，没有摄像头可以看演示：`/app/?demo`
- 强制语言：`?lang=zh` 或 `?lang=en`
- 手机上测试：`npm run start:phone`，手机和电脑连同一个局域网，打开终端里打印的 https 地址，接受自签名证书警告（需要系统里有 `openssl`）

首次打开摄像头要加载约 23 MB 的模型和 WASM。

## 手势和按键

拇指是“笔”，去点同一只手的食指、中指、无名指、小指，两只手一共八个词。按顺序把整句说完，会出现完整的句子和全部特效。双手食指尖相碰、拇指尖相碰（食指在上）比一个心，有彩蛋。捏不准时，直接点指尖上的词也行。

另外两个彩蛋：双手一高一低来回颠（“6 7”，认出后指尖的词收起，哪只手抬到顶就响一声“huss”；想换声音就放 `assets/sounds/huss-left.wav` 和 `huss-right.wav`）；用手机把默认黄色的 🦶 放大到铺满屏幕给摄像头看（只认这一个 emoji，另一台设备要用同一套 emoji 字体才认得准，例如都是苹果）。两个都还没在真实摄像头上调过，在网址后加 `?debug` 可以看识别读数。脚丫的声音可以换：把你有权使用的短音频放到 `assets/sounds/foot.wav`（这个文件不进 git）；没有时播放合成的吱吱声。

| 按键 | 作用 | 按键 | 作用 |
|---|---|---|---|
| `E` | 词和声音面板 | `R` | 开始 / 停止录制 |
| `K` | 手部线条 | `S` | 拍照 |
| `F` | 切换滤镜 | `1`–`8` | 触发某根手指 |
| `C` | 换摄像头 | `Enter` | 名字输入完成 |
| `M` | 镜像画面 | `Esc` | 关闭面板 |

## 写一封情书

1. 打开应用，填 TA 的名字。
2. 按 `E`，选一句现成的话，或者自己改每根手指的词和特效（词最多 16 个字符，名字 24 个）。
3. 在“寄给 TA”里填你的名字，点“复制情书链接”。

内容全部编码在链接的 `#l=…` 部分。浏览器不会把 `#` 后面发给服务器，但它**没有加密**：拿到链接的人（包括转发它的聊天软件）都能读出来。`localhost` 的链接只能在你自己电脑上打开，要寄给别人请先[部署](#部署)。你录的声音不会跟着链接走。

## 声音

面板里有三种：

- **系统声音**（默认）：浏览器自带，不用配置。录制视频时录不进去。
- **我录的声音**（零配置，推荐）：点每个词旁边的 ● 自己录（每条最长 4 秒），只存在这台设备的浏览器里，能录进视频。
- **AI 声音**：只在用 `npm start` 本地运行时可用，静态部署的网站上没有。

### 千问（阿里云 DashScope）

```bash
cp .env.example .env      # 填 DASHSCOPE_API_KEY
npm start                 # 应用里按 E，声音选 “AI 声音”
```

国际站账号另外设置 `DASHSCOPE_BASE_URL=https://dashscope-intl.aliyuncs.com`。默认模型 `qwen-audio-3.1-tts-flash`，默认音色 `longanhuan_v3.1`。

千问这条链路是按官方文档写的，**还没有用真实的 API Key 测过**。如果默认地址报错，把 `DASHSCOPE_BASE_URL` 换成百炼控制台给出的业务空间专属域名（形如 `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com`）。

**克隆自己的声音**：录一段 10–20 秒、只有一个人清楚说话的音频（WAV 16-bit / MP3 / M4A，最长 60 秒，不超过 10 MB，采样率至少 16 kHz），然后：

```bash
node scripts/clone-voice.mjs me.wav myvoice --yes-this-is-my-voice
```

把它打印的 `QWEN_TTS_VOICE=…` 加进 `.env`，重启 `npm start`。克隆出的音色只能配合创建时的 `QWEN_TTS_MODEL` 使用。创建音色免费，合成按量计费。录音会上传到阿里云。

**只克隆你自己的声音，或者明确同意了的人的声音。**

### 其他 OpenAI 兼容的语音服务 / 完全本地

在 `.env` 里设置 `TTS_BASE_URL`（优先于千问），需要时再加 `TTS_API_KEY`、`TTS_MODEL`、`TTS_VOICE`、`TTS_EXTRA`（并进请求体的 JSON）。

下面两个本地克隆方案**本项目没有测试过**，只是指个路：

- mlx-audio（Apple Silicon）：

  ```bash
  pip install "mlx-audio[server]"
  mlx_audio.server --port 8000
  ```

  ```ini
  TTS_BASE_URL=http://127.0.0.1:8000/v1
  TTS_MODEL=mlx-community/VoxCPM2-bf16
  TTS_EXTRA='{"ref_audio":"/abs/path/me.wav","ref_text":"录音里说的原话"}'
  ```

- IndexTTS-2.5（B 站 IndexTeam）：主要面向 NVIDIA / CUDA；用的是 bilibili Model Use License（不是 Apache / MIT）；没有内置 OpenAI 风格接口，需要自己包一层。

语音代理花的是你的额度，所以默认只回应本机。想让手机（`start:phone`）也能用 AI 声音，设置 `TTS_ALLOW_REMOTE=1`，这时局域网里能访问到它的人都能用。

## 摄像头打不开

| 现象 | 处理 |
|---|---|
| 提示需要安全连接 | 只有 `https://` 和 `localhost` 能用摄像头；用局域网 IP 访问请用 `npm run start:phone` |
| 微信、抖音里打不开 | App 内置浏览器通常拦摄像头。复制链接到 Safari 或 Chrome |
| 权限被拒绝 | 地址栏图标里允许摄像头。iPhone：设置 > Safari > 摄像头。Mac：系统设置 > 隐私与安全性 > 摄像头 |
| 被占用 | 关掉会议软件、相机等再试 |
| 模型加载失败 | 刷新重试；确认 `vendor/` 完整（`npm run check`） |
| 换了网络后手机打不开 https | 删掉 `.cert/`，重新运行 `npm run start:phone` |

## 部署

任何支持 HTTPS 的静态托管都行，没有构建步骤，发布仓库根目录即可。仓库里带了 Vercel、Netlify、Cloudflare Pages 和 GitHub Pages（手动触发）的配置。步骤见 [AGENTS.md](AGENTS.md)。

注意：用命令行从本地目录直接上传时，别把 `.env` 传上去（AGENTS.md 里有安全的做法）。

## 隐私

- 摄像头画面在你的浏览器里处理，本项目不上传画面，也没有统计脚本。
- MediaPipe 库按它自己的说明（`vendor/mediapipe/NOTICE`）会向 Google 发送性能和使用指标（不含画面）。应用页的 Content-Security-Policy 只允许连接本站，按设计会拦下这个请求（控制台可能因此出现一条 CSP 报错）。
- 设置和你的录音存在本机浏览器里。拍照和录像只在你自己保存或分享时离开设备。
- 用“AI 声音”时，要读的文字会发给你配置的语音服务。部分浏览器的系统声音是在线合成的，文字会发给浏览器厂商。
- 情书链接没有加密（见上文）。网站托管方照常能看到访问日志。

## 致谢

灵感来自小饼干 lilian.chiuuu 发在抖音的一条 “handtracking letter” 视频。本项目是独立实现，代码和美术都是自己做的。

手部与人脸识别用 [MediaPipe](https://github.com/google-ai-edge/mediapipe)，字体 Poppins。

## 许可

[MIT](LICENSE)。第三方组件见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

歌曲模式（`app/?songs`）里的歌曲音频（`assets/songs`）和歌词不在 MIT 范围内：作者声明已购买版权，不授权他人复制、分享或部署；fork 后请换成你自己有权使用的内容。
