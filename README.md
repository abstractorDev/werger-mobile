<div dir="rtl">

# Wergêr Mobile (ورگێر)

**اپلیکیشن اندرویدی ترجمهٔ هوشمند و ساختاریافتهٔ کتاب‌های الکترونیکی (EPUB / TXT / MD) با تکیه بر SQLite و مدل‌های Gemini**

[![Download APK](<https://img.shields.io/badge/Download-Android%20APK%20(v1.0.0)-2563EB?style=for-the-badge&logo=android&logoColor=white>)](https://github.com/abstractorDev/werger-mobile/releases/latest) [![Platform](<https://img.shields.io/badge/Platform-Android%20(Expo%20%2F%20React%20Native)-0F172A?style=for-the-badge>)](https://github.com/abstractorDev/werger-mobile) [![Database](<https://img.shields.io/badge/Database-SQLite%20(WAL)-003B57?style=for-the-badge&logo=sqlite&logoColor=white>)](https://github.com/abstractorDev/werger-mobile)

---

## مشخصات پروژهٔ دانشگاهی

| عنوان                             | مشخصات                                             |
| :-------------------------------- | :------------------------------------------------- |
| **نام و نام خانوادگی دانشجو**     | رئوف نبی                                           |
| **نام استاد راهنما**              | شهریار رستمی                                       |
| **نام دانشگاه**                   | دانشگاه ملی مهارت سنندج                            |
| **عنوان درس**                     | برنامه‌نویسی موبایل                                |
| **محیط‌های توسعه (IDE / Editor)** | Visual Studio Code و Android Studio                |
| **نسخهٔ فعلی**                    | `v1.0.0` (شناسهٔ بسته: `com.abstractordev.werger`) |

---

## 📥 دانلود فایل نصبی اندروید (APK)

برای نصب مستقیم و مستقل اپلیکیشن روی گوشی اندرویدی (بدون نیاز به کامپیوتر یا Expo Go)، آخرین نسخهٔ کامپایل‌شدهٔ **Release APK** را از بخش Releases گیت‌هاب دریافت کنید:

- **[مشاهدهٔ تمام نسخه‌ها در بخش Releases](https://github.com/abstractorDev/werger-mobile/releases)**
- **[دانلود مستقیم آخرین نسخه (`Werger-v1.0.apk`)](https://github.com/abstractorDev/werger-mobile/releases/latest)**

> **نکتهٔ نصب:** پس از دانلود فایل `Werger-v1.0.apk`، در صورت درخواست سیستم‌عامل، مجوز نصب از منابع ناشناس (_Install unknown apps_) را برای فایل‌منیجر یا مرورگر خود فعال کنید.

---

## 📖 معرفی پروژه

**Wergêr** (در زبان کردی به معنای «مترجم») ابتدا به‌عنوان یک پایپ‌لاین ترجمهٔ کتاب مبتنی بر Node.js طراحی شد و در این پروژه به‌طور کامل به یک **اپلیکیشن اندرویدی مستقل (Local-First)** با **React Native و Expo** بازطراحی و پیاده‌سازی شده است.

هدف اصلی Wergêr حل چالش‌های رایج در ترجمهٔ کتاب‌های بلند با مدل‌های زبانی بزرگ (LLM) است: حفظ یکپارچگی متن، جلوگیری از ازدست‌رفتن پیشرفت هنگام قطعی اینترنت، مدیریت محدودیت‌های سهمیه (Rate Limit / 429)، حفظ ثبات اصطلاحات تخصصی با واژه‌نامه و ارائهٔ تجربهٔ مطالعهٔ استاندارد فارسی (راست‌چین) مستقیماً روی موبایل.

---

## ✨ ویژگی‌ها و معماری کلیدی

- **استخراج بومی کتاب داخل گوشی (Client-Side EPUB/TXT/MD Parser):** باز کردن فایل‌های `.epub` به‌صورت کامل روی دستگاه کاربر با استفاده از `JSZip` (خواندن `container.xml`، `OPF manifest` و ترتیب دقیق فصول از `spine`)، تبدیل ساختار HTML به متن استاندارد و تقسیم هوشمند به قطعات (Chunks).
- **ماشین حالت پایدار با پایگاه دادهٔ SQLite:** ذخیرهٔ تمامی کتاب‌ها، قطعات متنی، وضعیت ترجمه (`pending`، `processing`، `completed`، `error`)، واژه‌نامه و تنظیمات در دیتابیس رابطه‌ای `expo-sqlite` (با حالت `WAL` و `Foreign Keys`). در صورت توقف یا قطعی اینترنت، فرآیند دقیقاً از همان قطعهٔ ناتمام ادامه می‌یابد.
- **کشف زندهٔ مدل‌ها و انتخاب خودکار (Dynamic Model Discovery & Auto-Probe):** دریافت خودکار لیست آخرین مدل‌های متنی فعال روی کلید API کاربر از Endpoint رسمی `/v1beta/models`، حذف خودکار مدل‌های غیرمرتبط (تصویری، صوتی و ویدیویی) و تست هوشمند برای یافتن بهترین مدلِ دارای سهمیه.
- **تغییر خودکار مدل هنگام اتمام سهمیه (Auto-Fallback Chain):** در صورت مواجهه با خطای سهمیه (`429`) یا خطای سرور حین ترجمه، موتور به‌صورت خودکار و بدون دخالت کاربر به مدل متنی بعدی در زنجیره سوییچ می‌کند.
- **پشتیبانی از سطوح سه‌گانهٔ تفکر (3-Level Thinking Config):** قابلیت تنظیم سطح استدلال مدل در چهار حالت (`پیش‌فرض مدل`، `Low`، `Medium`، `High`) با تطبیق خودکار برای مدل‌هایی که از این پارامتر پشتیبانی نمی‌کنند.
- **معماری هیبریدی (Auto / Local / Server):** اجرای کامل و مستقل روی گوشی به‌صورت پیش‌فرض (`Local-First`)، با قابلیت اتصال به سرور شخصی Wergêr و بازگشت خودکار به حالت محلی در صورت آفلاین بودن سرور.
- **تزریق هوشمند واژه‌نامه (Dynamic Glossary Injection):** اسکن متن هر دسته (Batch) پیش از ارسال و تزریق صرفاً اصطلاحات تخصصی موجود در همان بخش برای کاهش مصرف توکن و افزایش دقت ترجمه.
- **ذخیره‌سازی امن کلید API:** نگهداری کلید `GEMINI_API_KEY` در مخزن رمزنگاری‌شدهٔ سیستم‌عامل اندروید (`expo-secure-store` / Android Keystore).
- **کنسول ترجمهٔ زنده و کتاب‌خوان فارسی (RTL Reader):**
  - نمایش درصد پیشرفت، آمار زندهٔ چانک‌ها و گزارش لحظه‌ای موتور (`Live Log`).
  - جلوگیری از خاموش شدن صفحه حین ترجمه (`expo-keep-awake`).
  - کتاب‌خوان داخلی کاملاً راست‌چین با سه تم (**روشن، سپیا و شب**)، تغییر اندازهٔ فونت و **حالت دوزبانه** (مقایسهٔ متن انگلیسی و ترجمهٔ فارسی).
  - خروجی و اشتراک‌گذاری مستقیم کتاب ترجمه‌شده در دو فرمت **HTML راست‌چین** و **Markdown** از طریق `expo-sharing`.

---

## 🛠 ابزارها، ادیتورها و تکنولوژی‌های استفاده‌شده

### محیط‌های توسعه

- **Visual Studio Code (VS Code):** ویرایشگر اصلی کدنویسی TypeScript، مدیریت ساختار Expo Router، دیباگینگ و کنترل نسخه با Git.
- **Android Studio:** مدیریت Android SDK، ابزارهای `adb` و پلتفرم بیلد بومی Gradle برای کامپایل مستقل و آفلاین فایل نهایی `APK`.

### پشتهٔ فنی (Tech Stack)

- **فریم‌ورک و زبان:** React Native، Expo (SDK 58)، Expo Router، TypeScript
- **پایگاه دادهٔ محلی:** `expo-sqlite` (SQLite رابطه‌ای با ۴ جدول اصلی: `books`، `chunks`، `glossary` و `app_settings`)
- **امنیت و فایل‌سیستم:** `expo-secure-store`، `expo-document-picker`، `expo-file-system`، `expo-sharing`، `expo-keep-awake`
- **پردازش EPUB:** `jszip` (پارس اختصاصی OPF/Spine و تبدیل HTML به متن ساختاریافته)
- **هوش مصنوعی:** Google Gemini REST API (`v1beta`) با پشتیبانی از پردازش دسته‌ای (JSON Batching) و خانوادهٔ مدل‌های متنی Gemini / Gemma

---

## 🗄 ساختار پایگاه داده (SQLite Schema)

پروژه از چهار جدول رابطه‌ای در فایل `werger.db` استفاده می‌کند:

1. **`books`:** نگهداری اطلاعات هر کتاب (`id`, `title`, `file_name`, `source_lang`, `target_lang`, `created_at`).
2. **`chunks`:** نگهداری تمام پاراگراف‌ها/قطعات هر کتاب با کلید خارجی متصل به `books` (`ON DELETE CASCADE`)، ترتیب قطعه (`chunk_index`)، متن اصلی، ترجمهٔ فارسی و وضعیت (`pending` / `processing` / `completed` / `error`).
3. **`glossary`:** نگهداری واژه‌نامهٔ عمومی یا اختصاصی هر کتاب (`source_term`, `target_term`).
4. **`app_settings`:** ذخیرهٔ تنظیمات موتور ترجمه، حالت هیبریدی، سطح تفکر، اندازهٔ دسته و کش لیست مدل‌های فعال.

---

## 📂 ساختار پوشه‌های پروژه

```text
werger-mobile/
├── app.json                      # تنظیمات Expo، پلاگین‌های بومی و شناسهٔ بستهٔ اندروید
├── metro.config.js               # پیکربندی باندلر Metro (پشتیبانی wasm برای وب)
└── src/
    ├── app/                      # صفحات و مسیریابی فایل‌محور (Expo Router)
    │   ├── _layout.tsx           # لایهٔ اصلی ناوبری (Stack)
    │   ├── index.tsx             # صفحهٔ کتابخانه و ایمپورت کتاب
    │   ├── settings.tsx          # تنظیمات کلید API، مدل‌ها، Thinking و حالت هیبریدی
    │   ├── glossary.tsx          # مدیریت واژه‌نامهٔ تخصصی
    │   └── book/[id].tsx         # کنسول ترجمهٔ زنده + کتاب‌خوان فارسی + خروجی
    ├── db/
    │   └── database.ts           # لایهٔ SQLite، اسکیما و توابع تراکنشی CRUD
    ├── services/
    │   ├── epubExtractor.ts      # استخراج‌گر EPUB/TXT/MD و چانکر
    │   ├── settingsService.ts    # SecureStore، کشف زندهٔ مدل‌ها و Auto-Probe
    │   ├── translationEngine.ts  # موتور ترجمهٔ دسته‌ای، Auto-Fallback و حالت هیبریدی
    │   └── exportService.ts      # ساخت و اشتراک‌گذاری خروجی HTML راست‌چین و Markdown
    └── types/
        └── werger.ts             # تعاریف TypeScript کل پروژه
```

---

## 🚀 راه‌اندازی محیط توسعه و بیلد محلی APK

### ۱. نصب وابستگی‌ها و اجرای محیط توسعه

```bash
git clone https://github.com/abstractorDev/werger-mobile.git
cd werger-mobile
npm install
npx expo start
```

### ۲. بیلد محلی فایل نصبی اندروید (Release APK)

پس از نصب Android SDK و تنظیم `ANDROID_HOME`:

```bash
npx expo prebuild --platform android
cd android
./gradlew assembleRelease
```

فایل خروجی در مسیر `android/app/build/outputs/apk/release/app-release.apk` تولید می‌شود.

---

## 📌 نحوهٔ استفاده از اپلیکیشن

1. پس از نصب اپلیکیشن **Wergêr**، وارد بخش **تنظیمات** شوید، کلید Gemini API خود را وارد کنید و روی **«تست و یافتن مدل فعال»** بزنید تا بهترین مدلِ دارای سهمیه به‌صورت خودکار انتخاب شود.
2. در صورت نیاز، اصطلاحات تخصصی حوزهٔ کتاب را در بخش **واژه‌نامه** ثبت کنید.
3. در صفحهٔ اصلی روی **«+ افزودن کتاب»** بزنید و یک فایل `.epub`، `.txt` یا `.md` از حافظهٔ گوشی انتخاب کنید.
4. وارد کتاب شوید، دکمهٔ **«ترجمهٔ ۱ دسته»** یا **«شروع ترجمهٔ خودکار»** را بزنید و پس از تکمیل، در تب **«کتاب‌خوان فارسی»** متن را مطالعه کنید یا خروجی `HTML` / `Markdown` بگیرید.

</div>
