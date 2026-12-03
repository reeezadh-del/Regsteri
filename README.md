# هم‌صدا — پل تماس و پیامک اندروید به آیفون

وب‌اپلیکیشن نصب‌پذیر (PWA) و سرور رله لحظه‌ای (`Express + WebSocket + WebRTC`) برای انتقال تماس‌ها و پیامک‌های گوشی اندروید به آیفون و برقراری تماس و ارسال پیامک از آیفون.

## میزبانی خودکار رابط کاربری روی GitHub Pages

فایل `.github/workflows/deploy-pages.yml` طوری تنظیم شده است که با هر Push روی شاخه `main`، نسخه PWA برای **GitHub Pages** ساخته و منتشر شود:

1. پروژه را در یک مخزن گیت‌هاب Push کنید:
   ```bash
   git init
   git add .
   git commit -m "Deploy HamSeda"
   git branch -M main
   git remote add origin https://github.com/USERNAME/REPO_NAME.git
   git push -u origin main
   ```
2. در مخزن گیت‌هاب وارد مسیر **Settings → Pages** شوید و در بخش **Build and deployment** گزینه **Source** را روی **GitHub Actions** قرار دهید.
3. پس از چند ثانیه، آدرس `https://USERNAME.github.io/REPO_NAME/` فعال می‌شود و می‌توانید آن را روی آیفون و اندروید نصب کنید.
4. در مودال **اتصال دستگاه**، آدرس سرور رله (به‌صورت پیش‌فرض سرور ابری فعال یا سرور Node.js اختصاصی خودتان) قابل مشاهده و تغییر است.

## اجرای سرور رله اختصاصی (Node.js / Docker)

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

## برنامه مستقل اندروید (`android-app/`)

پروژه کامل و بومی اندروید (Kotlin) در پوشه `android-app/` قرار دارد. پس از پوش کردن به گیت‌هاب، ورک‌فلو **Build Android APK** فایل نصب `app-debug.apk` را می‌سازد و از بخش **Actions → Build Android APK → Artifacts** قابل دانلود و نصب روی گوشی اندروید است.

