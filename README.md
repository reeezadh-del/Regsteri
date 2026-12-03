# هم‌صدا — پل تماس و پیامک اندروید به آیفون

وب‌اپلیکیشن نصب‌پذیر (PWA) و سرور رله لحظه‌ای (`Express + WebSocket + WebRTC`) برای انتقال تماس‌ها و پیامک‌های گوشی اندروید به آیفون و برقراری تماس و ارسال پیامک از آیفون.

## ۱. میزبانی رابط کاربری روی GitHub Pages

فایل `.github/workflows/deploy-pages.yml` با هر Push روی `main` یا `master` نسخه PWA را روی GitHub Pages منتشر می‌کند:

1. در مخزن گیت‌هاب وارد **Settings → Pages** شوید و **Source** را روی **GitHub Actions** قرار دهید.
2. (اختیاری) اگر آدرس سرور رله ثابت دارید، در **Settings → Secrets and variables → Actions → Variables** متغیر `VITE_RELAY_URL` را ثبت کنید تا به‌طور پیش‌فرض در نسخه گیت‌هاب پیجز قرار بگیرد.

## ۲. اجرای سرور رله عمومی (رایگان روی Render یا Docker)

> **توجه مهم:** آدرس‌های پیش‌نمایش AI Studio (`ais-pre-...` یا `ais-dev-...`) پشت صفحه ورود گوگل هستند و به درخواست‌های WebSocket از اپلیکیشن اندروید پاسخ `302` می‌دهند. برای اتصال واقعی گوشی اندروید و آیفون، سرور رله Node.js را روی یکی از روش‌های زیر اجرا کنید:

### روش الف — استقرار رایگان روی Render (پیشنهادی با فایل `render.yaml`)
1. وارد [render.com](https://render.com) شوید و گزینه **New + → Blueprint** را بزنید.
2. همین مخزن گیت‌هاب را انتخاب کنید؛ تنظیمات از `render.yaml` خوانده می‌شود و سرور با پشتیبانی کامل از WebSocket (`wss://`) روی آدرسی مثل `https://hamseda-relay.onrender.com` بالا می‌آید.
3. همین آدرس را در برنامه اندروید و بخش **اتصال** در آیفون وارد کنید.

### روش ب — اجرا با Node.js یا Docker
```bash
npm install --legacy-peer-deps
npm run build
NODE_ENV=production PORT=3000 npm start
```

یا با Docker:

```bash
docker build -t hamseda-bridge .
docker run -d -p 3000:3000 -v hamseda_data:/app/data --name hamseda hamseda-bridge
```

## ۳. برنامه مستقل اندروید (`android-app/`)

پروژه کامل و بومی اندروید (Kotlin) در پوشه `android-app/` قرار دارد. با Push به گیت‌هاب، ورک‌فلو **Build Android APK** فایل `app-debug.apk` را می‌سازد که از بخش **Actions → Build Android APK → Artifacts** قابل دانلود و نصب است.
