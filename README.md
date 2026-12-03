# هم‌صدا — پل تماس و پیامک اندروید به آیفون

وب‌اپلیکیشن نصب‌پذیر (PWA) و سرور رله لحظه‌ای (`Express + WebSocket + WebRTC`) برای انتقال تماس‌ها و پیامک‌های گوشی اندروید به آیفون و برقراری تماس و ارسال پیامک از آیفون.

## انتشار روی گیت‌هاب و اجرای سرور

> **نکته فنی مهم:** سرویس **GitHub Pages** فقط فایل‌های استاتیک HTML/JS را میزبانی می‌کند و نمی‌تواند سرور Node.js و WebSocket (`server.ts`) را اجرا کند. برای استفاده از گیت‌هاب، مخزن را در گیت‌هاب قرار دهید و آن را به یک سرویس اجرای Node.js/Docker (مانند **Render**، **Railway**، **Fly.io** یا سرور شخصی Ubuntu با Docker) متصل کنید.

### ۱. ارسال پروژه به گیت‌هاب

```bash
git init
git add .
git commit -m "Initial commit: HamSeda Android-to-iPhone call and SMS bridge"
git branch -M main
git remote add origin https://github.com/USERNAME/REPO_NAME.git
git push -u origin main
```

### ۲. اجرا روی سرور با Node.js 22+

```bash
npm ci
npm run build
NODE_ENV=production PORT=3000 npm start
```

### ۳. اجرا با Docker

```bash
docker build -t hamseda-bridge .
docker run -d -p 3000:3000 -v hamseda_data:/app/data --name hamseda hamseda-bridge
```
