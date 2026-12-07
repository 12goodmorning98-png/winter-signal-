# 冬夜放映室 · Winter Signal

互动粒子圣诞树。可以编辑祝福、加入照片、选择背景音乐，并分享互动贺卡。

- 点击「散成星云」查看照片星环。点击照片可以放大。
- 在「换音乐」中选择 MP3。歌曲和相册保存在当前浏览器中。
- 「分享」可以生成祝福链接、含照片预览的链接，或导出完整作品文件。
- 摄像头手势识别在浏览器本机运行。使用摄像头需要 HTTPS 或本机回环地址。

## 本地启动

```sh
pnpm install --frozen-lockfile
pnpm dev
```

第一次构建会下载并校验 MediaPipe 手势模型。`pnpm build` 将静态网站输出到 `dist/`，其中包含模型和运行库。GitHub Pages 的发布来源使用 GitHub Actions。

默认配乐为 MOSEN 编配的《We Wish You a Merry Christmas》。MediaPipe 模型和运行时，以及 Three.js 和 QRCode 的第三方许可包含在 `public/` 对应目录。
