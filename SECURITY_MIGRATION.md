# تقوية الأمان - المرحلة 1 (كود + ملفات جاهزة للتنفيذ)

هذا الملف يشرح اللي اتغيّر، وإيه اللي لازم **إنت** تعمله بنفسك، وإيه اللي لسه مش مغطى.
مفيش حاجة اتحذفت من الداتا. مفيش push ولا تغيير على الريموت من ناحية الأدوات.

---

## 1. اعمل نسخة احتياطية قبل أي حاجة

قبل ما تشغّل أي SQL أو تنشر أي rules:

1. **Firestore**: Firebase Console → Firestore Database → Import/Export → Export
   (أو `gcloud firestore export gs://<bucket>/gymworkout-$(date +%F)`)
2. **Supabase**: Dashboard → Database → Backups (تأكد إن فيه backup حديث)، أو:
   `pg_dump "$SUPABASE_DB_URL" -Fc -f gymworkout_before_security.dump`
3. **الكود**: `git checkout -b backup-before-security` وارفعها لو حبيت نقطة رجوع على GitHub.

---

## 2. متغيرات البيئة (Vercel → Settings → Environment Variables)

| الاسم | عندك؟ | القيمة / ملاحظات |
|---|---|---|
| `SESSION_SECRET` | **موجود ✅** | لازم يفضل موجود. لو اتحذف، كل `/api/auth/*` هترجع 503 والـ login هيقف. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | **موجود ✅** | مطلوب قبل نشر rules المرحلة 2 (السيرفر بيقرا Firestore بيه). |
| `FIREBASE_PROJECT_ID` | **موجود ✅** | اختياري أصلاً، افتراضيًا بيتقرأ من `firebase-applet-config.json`. |
| `TELEGRAM_WEBHOOK_SECRET` | اختياري | لو ضفته، لازم تعيد "Set Webhook" من الأدمن بانل عشان تليجرام يبعته. |
| `ADMIN_BOOTSTRAP_PASSWORD` | **مش محتاجه** | بيُستخدم مرة واحدة بس لإنشاء أول أدمن على داتا فاضية، وإنت عندك أدمن بالفعل. متضيفهوش. |

> كل المتغيرات لازم تكون على **Production** و**Preview** الاتنين.

**مهم**: لو `SESSION_SECRET` مش موجود، كل مسارات `/api/auth/*` هترجع 503 والموقع مش هيعرف يعمل login.
فمتشيلهوش.

### 2.1 متغيرات البيئة: اللي بيتقرأ فعلاً واللي ميتقرأش

**بتتقرأ فعلاً في الكود:**
- `SUPABASE_URL` و`SUPABASE_SERVICE_ROLE_KEY`: دول أول أولوية في `server/supabaseProxy.ts` (سطر 22-31)، وكل نداءات Supabase من الفرونت بتمر عليهم عن طريق `/api/supabase`.
- `FIREBASE_PROJECT_ID`، `FIREBASE_SERVICE_ACCOUNT_JSON`، `SESSION_SECRET`.

**Fallbacks موجودة في الكود لكن مش محتاجها** (بتُستخدم بس لو المتغيرين الأساسيين ناقصين):
`SUPABASE_SECRET_KEY`, `SUPABASE_ANON_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
حذفها آمن، وأحسن للأمان (متسيبش مفاتيح أنون زيادة من غير داعي).

**مش موجودة في الكود خالص، فحذفها آمن 100%:**
- المتغيرات اللي بتبدأ بـ `POSTGRES_` (السبعة اللي عندك): مفيش أي ملف في الريبو بيقرأ `POSTGRES_*`.
- `SUPABASE_JWT_SECRET`: مفيش أي ملف بيقرأه.

> نصيحة: احذفهم من Vercel بعد ما تتأكد إن الموقع شغال، من غير استعجال.

---

## 3. إيه اللي اتغيّر في الكود

### الأمان المشترك (ملف واحد للـ express وللـ serverless)
- `server/security.ts`: توكن HMAC-SHA256 (stateless، من غير أي state في الميموري)، هاش باسورد `scrypt` المدمج في Node، قبول الهاش القديم `sha256_v1` وتحويله تلقائي، `requireAuth`, `canActAs`, `publicError`, `verifyTelegramWebhook`.
- `server/firestoreAdmin.ts`: تهيئة firebase-admin من `FIREBASE_SERVICE_ACCOUNT_JSON` (لو مش موجود، بيرجع null والكود بيكمل بالطريقة القديمة).
- `server/accountStore.ts`: قراءة/كتابة حسابات الدخول (admin SDK أولًا، REST للقراءة كـ fallback).
- `server/authService.ts`: `handleLogin` / `handleVerify2FA` / `handleSession` / `handleCheckPassword`.
  - تحقق الباسورد على السيرفر، وإعادة الهاش **في مكانها** عند أول login ناجح.
  - تحدي 2FA بتوكن موقّع 5 دقايق، والسيكرت مش بيروح للمتصفح.
  - أكواد الاحتياط بتتحرق (تُستهلك) على السيرفر قبل الدخول.
  - تنبيهات تليجرام الأمنية بقت بتتبعت من السيرفر (مش من المتصفح).
  - إنشاء أول أدمن من `ADMIN_BOOTSTRAP_PASSWORD` لما مفيش أي أدمن.
  - بيرجع `firebaseToken` (custom token) لما الـ admin SDK متظبط.
- `api/auth/login.ts`, `api/auth/verify-2fa.ts`, `api/auth/session.ts`, `api/auth/check-password.ts`: نفس المسارات على Vercel.
- `server.ts`: نفس المسارات على Express + middleware `guardUser` / `guardAdmin`.

### حماية الـ API
- `/api/supabase`: `status` بس متاح من غير توكن. أي action تاني لازم توكن.
  - الأدمن: كل حاجة. المستخدم العادي: `admin_settings` بلوك، `user_accounts` سطره بس، أعمدة السر (password / two_factor_*) بتتشال، مفيش تغيير role، والحد الأقصى 5000 صف.
- تليجرام: `send` لمستخدم مسجّل، والباقي (`test`, `updates`, `send-document`, `webhook/*`, `senders/*`, `commands/sync`, `poll`) للأدمن بس.
- `webhook`: بيتحقق من `X-Telegram-Bot-Api-Secret-Token` لو `TELEGRAM_WEBHOOK_SECRET` موجود.
- `generate-date`, `stripe`, `water-intake`, `rest-timer`, `profile/background`: تسجيل دخول + إن المستخدم بيعدّل بياناته هو بس.
- `upload-audio`: أدمن فقط + امتداد مسموح + حد أقصى للحجم.
- رسائل الأخطاء بقت عامة (`publicError`)، التفاصيل بتروح للّوج.

### الفرونت
- `src/lib/authClient.ts`: `authFetch` بيضيف `Authorization: Bearer` لكل `/api/*`، وبيعمل logout لو رجع 401.
- `src/components/Login.tsx`: بقى بينادي `/api/auth/login` و`/api/auth/verify-2fa` بدل ما يقرأ الباسورد من الداتا في المتصفح.
- `src/App.tsx`: استعادة الجلسة من السيرفر، إعادة إصدار التوكن بعد تغيير اسم المستخدم، حذف سيد الأدمن الافتراضي `admin123123` من الكود.
- `src/lib/firebase.ts`: `signInWithCustomToken` بعد الدخول (مطلوب قبل نشر rules المرحلة 2).
- `src/utils/crypto.ts`: لو الهاش الجديد `scrypt$`، التحقق بيتم على السيرفر.

---

## 4. خطوات التنفيذ بالترتيب

1. **تأكد إن `SESSION_SECRET` موجود** على Production وPreview. هو موجود عندك بالفعل، فمفيش حاجة تضيفها.
   لو اتحذف، كل مسارات `/api/*` هتحتاج سر والـ login هيقف.
2. ارفع الكود على branch منفصل (شوف قسم 6) وانشره على Vercel Preview الأول، وبعد ما تجرّب اعمل merge.
3. جرّب: login بحساب عادي + حساب أدمن، تغيير الباسورد، 2FA لو مفعّل.
4. `FIREBASE_SERVICE_ACCOUNT_JSON` موجود عندك بالفعل. تأكد بس إن الـ deploy الجديد شايله، وبعد النشر
   اتأكد إن الدخول لسه شغال (السيرفر هيقرأ Firestore بالـ admin SDK بدل القراءة العامة).
5. **Supabase (اختياري الآن)**: نفّذ `supabase_rls_migration.sql` من SQL Editor.
   - الفرونت مش بيكلم Supabase مباشرة أصلاً: `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY` مش موجودين عندك،
     فكل حاجة بتمر على `/api/supabase` بمفتاح `SUPABASE_SERVICE_ROLE_KEY`.
   - `service_role` بيتخطى RLS، فالـ RLS **مش هيأثر على الفرونت ولا على الشاشات**.
     الخطر الوحيد لو الـ proxy رجع يوم لمفتاح anon بدل الـ service role.
   - التحذير المكتوب في أول ملف الـ SQL (عن مسار المتصفح المباشر) مش منطبق على حالتك، سيبك منه.
   - بعد التنفيذ: `/api/supabase` لازم يفضل شغال زي ما هو (مفيش أي تغيير مطلوب في الكود).
6. **Firestore (المرحلة 2)**: بعد ما كل حاجة فوق مستقرة، الصق محتوى `firestore.rules.phase2` في Firebase Console → Rules → Publish.
   - قبل النشر جرّبه في staging أو في Rules Playground.
   - لو حصلت مشكلة، ارجع لملف `firestore.rules` الحالي (موجود في الريبو).
7. **تليجرام**: لو ضفت `TELEGRAM_WEBHOOK_SECRET`، من الأدمن بانل اضغط "Set Webhook" تاني.

---

## 5. حاجات لازم تعرفها (محدودية صريحة)

- **مفيش field-level rules في Firestore**: `password` و`twoFactor*` لسه جوه مستندات `userAccounts`، فأي مستخدم مسجّل دخول يقدر يقراهم لحد ما تنفّذ خطوة النقل/التنظيف. سكربت النسخ `scripts/copy-user-secrets.mjs` بينسخ لـ `userSecrets` (نسخ فقط، الأصل بيفضل)، والتنظيف النهائي محتاج تعديل شاشات الأدمن (AdminPanel/2FA) وهو **مش جزء من التغيير ده**.
- **شاشات الأدمن 2FA** (`AdminPanel.tsx:2114-2129`) لسه بتكتب السيكرت في `userAccounts` من المتصفح. مش مغطاة.
- **`botToken`** لسه بيتبعت من المتصفح لمسارات تليجرام. المسارات بقت محمية بتوكن، لكن التوكن نفسه مش مخفي عن المستخدم المسجّل (الأدمن بس هو اللي بيشوفه في الشاشة).
- **مفيش rate limiting مشترك** (Vercel serverless متعدد instances). القفل الحالي بعد 5 محاولات في المتصفح فقط، ومسجّل كـ **not covered**.
- **التوكن المسروق مش قابل للإلغاء** قبل انتهاء مدته (7 أيام). الحل المستقبلي: إصدار توكن قصير + refresh.
- **تغيير اسم المستخدم**: التوكن بيتم إصداره من جديد من السيرفر بعد التغيير (`/api/auth/session` بـ POST). لو التغيير حصل من شاشة الأدمن لمستخدم تاني، المستخدم ده لازم يعمل login تاني.
- **حد حجم الطلب**: `express.json` بقى 20mb (كان 50mb). لو عندك رفع أكبر من 20mb هيترفض.
- **Vercel**: حد الطلب على الـ serverless 4.5MB، وده قيد المنصة مش الكود.
- **بدون `FIREBASE_SERVICE_ACCOUNT_JSON`**: إعادة هاش الباسورد مش بتحصل، وأكواد الاحتياط بترجع 503 بدل ما تتحرق (مقصود: منستعملش كود مرتين).

---

## 6. جاهز للرفع على GitHub

- **الـ branch المقترح**: `security/phase1-auth`
- **الـ commits** (منطقية، كل واحدة لوحدها):

| # | الرسالة |
|---|---|
| 1 | `chore(deps): add firebase-admin for server-side Firestore access` |
| 2 | `feat(security): shared server auth core (scrypt hashing, stateless HMAC tokens, login/2FA/session)` |
| 3 | `feat(security): require auth on supabase and telegram API routes in express and serverless` |
| 4 | `feat(auth): move the web login to the server-issued session token` |
| 5 | `docs(security): phase 2 firestore rules, supabase RLS migration and copy script` |

أوامر الرفع (تنفّذها إنت):

```bash
git remote add origin https://github.com/Usernew0/gym-workout.git   # لو مش مضاف
git push -u origin security/phase1-auth
```

وبعدها اعمل Pull Request على GitHub لو حبيت مراجعة قبل الدمج.

---

## 7. اللي اتعمل في الاختبار

- `npx tsc --noEmit`: ناجح (exit 0) على الكود بعد كل التعديلات.
- `npm ci` ثم `npm run build` (vite build + esbuild للـ server): ناجح (exit 0).
  - ملاحظة: أول تجربة build فشلت عندي لأن `react-is` (peer dependency لـ recharts) مكانش متثبت في بيئة الاختبار.
    نفس الفشل بيحصل على الكود الأصلي قبل تعديلاتي، و`npm ci` على Vercel بيثبته تلقائيًا.
- **مفيش** تشغيل فعلي للموقع، ولا login حقيقي، ولا نشر rules، ولا تنفيذ SQL. كل ده لسه محتاج تجربة منك.
