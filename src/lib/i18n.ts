/**
 * Language support: English and Arabic, with the layout mirrored for Arabic.
 *
 * Every string the app shows is looked up here by key. Screens that are not
 * translated yet fall back to their English text, so adding a language never
 * leaves a blank label on screen.
 */
export type Lang = 'en' | 'ar';

export const LANG_STORAGE_KEY = 'love_app_lang';

export const LANGS: { id: Lang; label: string; native: string }[] = [
  { id: 'en', label: 'English', native: 'English' },
  { id: 'ar', label: 'Arabic', native: 'العربية' },
];

type Entry = { en: string; ar: string };

export const strings: Record<string, Entry> = {
  // Login screen
  'login.tagline': { en: 'Train Hard · Track Everything', ar: 'تدرّب بجد · تابع كل شيء' },
  'login.username': { en: 'Username', ar: 'اسم المستخدم' },
  'login.password': { en: 'Password', ar: 'كلمة المرور' },
  'login.usernamePlaceholder': { en: 'e.g. username', ar: 'مثال: username' },
  'login.showPassword': { en: 'Show password', ar: 'إظهار كلمة المرور' },
  'login.hidePassword': { en: 'Hide password', ar: 'إخفاء كلمة المرور' },
  'login.submit': { en: 'Enter the Gym', ar: 'تسجيل الدخول إلى النادي' },
  'login.forgot': { en: 'Forgot your password?', ar: 'نسيت كلمة المرور؟' },
  'login.forgotHelp': {
    en: 'Enter your username. The gym gets a request and sets a new password for you.',
    ar: 'اكتب اسم المستخدم. الطلب هيوصل للجيم وهيحدد لك كلمة مرور جديدة.',
  },
  'login.forgotPlaceholder': { en: 'Your username', ar: 'اسم المستخدم بتاعك' },
  'login.forgotAria': { en: 'Username for the password request', ar: 'اسم المستخدم لطلب كلمة المرور' },
  'login.sendRequest': { en: 'Send request', ar: 'أرسل الطلب' },
  'login.sending': { en: 'Sending…', ar: 'جاري الإرسال…' },
  'login.requestSent': {
    en: 'Request sent. The gym will set a new password for you, then you can sign in with it.',
    ar: 'تم إرسال الطلب. الجيم هيحدد لك كلمة مرور جديدة وبعدها تقدر تدخل بيها.',
  },
  'login.language': { en: 'Language', ar: 'اللغة' },

  // Progress page and the empty state
  'progress.week': { en: 'Week', ar: 'الأسبوع' },
  'empty.noPlans': { en: 'No workout plans yet', ar: 'لا توجد خطط تمرين بعد' },
  'empty.noPlansHint': {
    en: 'Upload a sheet to get started, or wait for your coach to assign one.',
    ar: 'ارفع جدولاً للبدء، أو انتظر أن يعيّن لك المدرب خطة.',
  },
  'empty.upload': { en: 'Upload a sheet', ar: 'رفع جدول' },

  // App shell
  'nav.dashboard': { en: 'Dashboard', ar: 'الرئيسية' },
  'nav.workouts': { en: 'My Workouts', ar: 'تماريني' },
  'nav.weight': { en: 'Body Weight', ar: 'وزن الجسم' },
  'nav.upload': { en: 'Upload Sheet', ar: 'رفع شيت' },
  'nav.progress': { en: 'Progress', ar: 'التقدم' },
  'nav.profile': { en: 'Profile', ar: 'الملف الشخصي' },
  'nav.logout': { en: 'Logout', ar: 'خروج' },

  // Progress page
  'progress.title': { en: 'Progress Overview', ar: 'نظرة على التقدم' },
  'trends.volume': { en: 'Volume', ar: 'الحجم' },
  'trends.setsLogged': { en: 'Sets logged', ar: 'المجموعات المسجلة' },
  'trends.avgCompletion': { en: 'Avg completion', ar: 'متوسط الإنجاز' },
  'trends.bestWeek': { en: 'Best week', ar: 'أفضل أسبوع' },
  'trends.weeklyVolume': { en: 'Weekly volume', ar: 'الحجم الأسبوعي' },
  'trends.topSetPerWeek': { en: 'Top set per week', ar: 'أعلى مجموعة كل أسبوع' },
  'trends.topSet': { en: 'Top set', ar: 'أعلى مجموعة' },
  'trends.noSets': { en: 'No sets logged yet', ar: 'لا توجد مجموعات مسجلة بعد' },
  'trends.noSetsHint': {
    en: 'Log your sets during a workout and the weekly trend builds itself.',
    ar: 'سجّل مجموعاتك أثناء التمرين ليُبنى الرسم الأسبوعي تلقائياً.',
  },
  'trends.noWeight': { en: 'No weight logged for this exercise', ar: 'لا توجد أوزان مسجلة لهذا التمرين' },
  'trends.noWeightHint': {
    en: 'Log a weight and reps on any set to see it here.',
    ar: 'سجّل وزناً وعدّات في أي مجموعة ليظهر هنا.',
  },

  // Coach adherence
  'coach.title': { en: 'Coach adherence', ar: 'متابعة المدرب' },
  'coach.subtitle': {
    en: 'Sets logged in the last 7 days against the sets each member\'s own plan asks for in a week.',
    ar: 'المجموعات المسجلة في آخر ٧ أيام مقابل اللي خطة كل عضو بتطلبه في الأسبوع.',
  },
  'coach.nudge': { en: 'member needs a nudge', ar: 'عضو محتاج متابعة' },
  'coach.nudgePlural': { en: 'members need a nudge', ar: 'أعضاء محتاجين متابعة' },
  'coach.allGood': { en: 'Everyone is on their plan.', ar: 'كل الأعضاء ماشيين على خطتهم.' },
  'coach.member': { en: 'Member', ar: 'العضو' },
  'coach.status': { en: 'Status', ar: 'الحالة' },
  'coach.sets7': { en: '7-day sets', ar: 'مجموعات ٧ أيام' },
  'coach.adherence': { en: 'Adherence', ar: 'الالتزام' },
  'coach.planDone': { en: 'Plan done', ar: 'إنجاز الخطة' },
  'coach.lastLogged': { en: 'Last logged', ar: 'آخر تسجيل' },
  'coach.noMembers': { en: 'No members yet', ar: 'لسه مفيش أعضاء' },
  'coach.onTrack': { en: 'On track', ar: 'ملتزم' },
  'coach.slipping': { en: 'Slipping', ar: 'بيتأخر' },
  'coach.behind': { en: 'Behind', ar: 'متأخر' },
  'coach.inactive': { en: 'Inactive', ar: 'متوقف' },
  'coach.noPlan': { en: 'No plan', ar: 'مفيش خطة' },
  'coach.never': { en: 'never', ar: 'أبدًا' },
  'coach.today': { en: 'today', ar: 'النهاردة' },
  'coach.yesterday': { en: 'yesterday', ar: 'امبارح' },
  'coach.daysAgo': { en: 'd ago', ar: ' يوم' },
  // Dashboard hero, KPI tiles and the water card
  'dash.eyebrow': { en: 'Training Dashboard', ar: 'لوحة التدريب' },
  'dash.hint': {
    en: 'Select your workout title below and log weight (kg/lbs) & reps right here while training.',
    ar: 'اختر جدول التمرين أدناه وسجّل الوزن (كجم/رطل) والتكرارات هنا أثناء التمرين.',
  },
  'dash.plans': { en: 'Plans', ar: 'الخطط' },
  'dash.exercises': { en: 'Exercises', ar: 'التمارين' },
  'dash.weeks': { en: 'Weeks', ar: 'الأسابيع' },
  'dash.done': { en: 'Done', ar: 'المُنجز' },
  'water.title': { en: 'Water Intake', ar: 'شرب الماء' },
  'water.reached': { en: 'Daily target reached!', ar: 'تم الوصول إلى هدف اليوم!' },
  'water.left': { en: 'L left', ar: 'لتر متبقٍ' },
  'water.glasses': { en: 'glasses', ar: 'كوب' },
  'water.ml': { en: 'ml', ar: 'مل' },
  'water.calc': { en: 'Calculated from body weight', ar: 'محسوب من وزن الجسم' },
  'water.perDay': { en: '/day', ar: '/ اليوم' },
  'water.enterWeight': { en: 'Enter weight to auto-calculate L/day:', ar: 'أدخل الوزن لحساب اللترات اليومية تلقائيًا:' },
  'water.calculate': { en: 'Calculate', ar: 'احسب' },
  'water.reset': { en: 'Reset', ar: 'تصفير' },
  'water.resetTitle': { en: "Reset today's water count", ar: 'تصفير عدّاد الماء لليوم' },
  'water.decreaseAria': { en: 'Decrease water glasses', ar: 'تقليل أكواب الماء' },
  'water.increaseAria': { en: 'Increase water glasses', ar: 'زيادة أكواب الماء' },
  'water.botReminder': { en: 'Bot Reminder', ar: 'تذكير البوت' },
  'water.on': { en: 'ON', ar: 'مفعّل' },
  'water.off': { en: 'OFF', ar: 'متوقف' },

  // Workout sheet chrome
  'sheet.workouts': { en: 'Workouts', ar: 'الجداول' },
  'sheet.searchPlaceholder': {
    en: 'Search exercises across all workouts (e.g. Bench Press, Squat, Lat Pulldown)...',
    ar: 'ابحث عن التمارين في كل الجداول (مثل تمرين الضغط، السكوات، سحب الظهر)...',
  },
  'sheet.export': { en: 'Export', ar: 'تصدير' },
  'sheet.exercises': { en: 'exercises', ar: 'تمرين' },
  'sheet.weeks': { en: 'weeks', ar: 'أسابيع' },
  'sheet.supersets': { en: 'Includes Supersets', ar: 'يشمل مجموعات مركبة' },
  'sheet.tab': { en: 'Tab:', ar: 'التبويب:' },
  'sheet.assignedByCoach': { en: 'Assigned by coach', ar: 'معيّن من المدرب' },
  'sheet.overallProgress': { en: 'Overall progress', ar: 'التقدم الكلي' },
  'sheet.instructions': { en: 'Information & Instructions', ar: 'معلومات وتعليمات' },

  'sheet.set': { en: 'Set', ar: 'المجموعة' },
  'sheet.weight': { en: 'Weight', ar: 'الوزن' },
  'sheet.reps': { en: 'Reps', ar: 'التكرارات' },
  'sheet.rest': { en: 'Rest', ar: 'الراحة' },
  'sheet.wt': { en: 'Wt', ar: 'وزن' },

  'sheet.weekLabel': { en: 'Week:', ar: 'الأسبوع:' },
  'sheet.dayLabel': { en: 'Day:', ar: 'اليوم:' },
  'sheet.allDays': { en: 'All Days', ar: 'كل الأيام' },
  'sheet.weekN': { en: 'Week', ar: 'الأسبوع' },
  'sheet.target': { en: 'Target', ar: 'الهدف' },
  'sheet.setsWord': { en: 'sets', ar: 'مجموعات' },
  'sheet.repsWord': { en: 'reps', ar: 'تكرارات' },
  'sheet.targetRpe': { en: 'Target RPE', ar: 'هدف RPE' },
  'sheet.targetRir': { en: 'Target RIR', ar: 'هدف RIR' },
  'sheet.superset': { en: 'Superset', ar: 'مجموعة مركبة' },
  'sheet.note': { en: 'Note', ar: 'ملاحظة' },
  'sheet.history': { en: 'History by Weeks', ar: 'السجل حسب الأسابيع' },

  'sheet.warmup': { en: 'Warm-up', ar: 'الإحماء' },
  'sheet.addWarmup': { en: 'Add Warm-up', ar: 'إضافة إحماء' },
  'sheet.doneWord': { en: 'done', ar: 'مكتمل' },
  'sheet.noWarmup': {
    en: 'No warm-up drills added yet. Click + Add Warm-up above to set minutes, target sets & ramp-up sets.',
    ar: 'لا توجد تمارين إحماء بعد. اضغط + إضافة إحماء أعلاه لتحديد الدقائق والمجموعات المستهدفة ومجموعات التسخين.',
  },

  'profile.signOut': { en: "Sign Out", ar: "تسجيل الخروج" },
  'profile.infoTitle': { en: "Profile Information", ar: "بيانات الملف الشخصي" },
  'profile.infoSub': { en: "Your name &amp; training defaults", ar: "اسمك وإعداداتك الأساسية للتمرين" },
  'profile.fullName': { en: "Full / Display Name", ar: "الاسم الكامل / المعروض" },
  'profile.loginUsername': { en: "Login Username", ar: "اسم المستخدم" },
  'profile.gender': { en: "Gender", ar: "النوع" },
  'profile.male': { en: "Male", ar: "ذكر" },
  'profile.female': { en: "Female", ar: "أنثى" },
  'profile.other': { en: "Other", ar: "آخر" },
  'profile.defaultUnit': { en: "Default Unit", ar: "الوحدة الافتراضية" },
  'profile.changePassword': { en: "Change Password", ar: "تغيير كلمة المرور" },
  'profile.changePasswordSub': { en: "Verify your old password before setting a new one", ar: "أكّد كلمة المرور القديمة قبل تعيين كلمة جديدة" },
  'profile.oldPassword': { en: "Current (Old) Password", ar: "كلمة المرور الحالية" },
  'profile.newPassword': { en: "New Password", ar: "كلمة المرور الجديدة" },
  'profile.confirmPassword': { en: "Confirm New Password", ar: "تأكيد كلمة المرور الجديدة" },
  'profile.telegramTitle': { en: "Telegram Bot &amp; Alerts", ar: "بوت تيليجرام والتنبيهات" },
  'profile.telegramSub': { en: "Connect your Telegram account for instant notifications", ar: "اربط حساب تيليجرام لتصلك التنبيهات فورًا" },
  'profile.telegramUsername': { en: "Telegram Username", ar: "اسم المستخدم في تيليجرام" },
  'profile.telegramChatId': { en: "Telegram Chat ID", ar: "معرّف المحادثة في تيليجرام" },
  'profile.telegramAlerts': { en: "Receive Telegram workout &amp; security alerts", ar: "استلام تنبيهات التمرين والأمان عبر تيليجرام" },
  'profile.twoFaTitle': { en: "Two-Factor Authentication (2FA)", ar: "المصادقة الثنائية" },
  'profile.twoFaSub': { en: "Protect your login with Google Authenticator or Authy", ar: "احمِ تسجيل دخولك بتطبيق Google Authenticator أو Authy" },
  'profile.bgTitle': { en: "Website Background Image", ar: "صورة خلفية الموقع" },
  'profile.bgActive': { en: "Custom Background Active", ar: "الخلفية المخصصة مفعّلة" },
  'profile.bgDefault': { en: "Default Dark Theme", ar: "المظهر الداكن الافتراضي" },
  'profile.bgRemove': { en: "Remove Background", ar: "إزالة الخلفية" },
  'profile.bgDim': { en: "Background Dim / Readability Overlay", ar: "تعتيم الخلفية لسهولة القراءة" },
  'profile.phName': { en: "Enter your name", ar: "اكتب اسمك" },
  'profile.phUsername': { en: "Enter login username", ar: "اكتب اسم المستخدم" },
  'profile.phCurrent': { en: "Enter current password", ar: "اكتب كلمة المرور الحالية" },
  'profile.ariaOld': { en: "Toggle old password visibility", ar: "إظهار كلمة المرور الحالية" },
  'profile.phNew': { en: "Minimum 8 characters", ar: "٨ أحرف على الأقل" },
  'profile.ariaNew': { en: "Toggle new password visibility", ar: "إظهار كلمة المرور الجديدة" },
  'profile.phConfirm': { en: "Re-enter new password", ar: "أعد كتابة كلمة المرور الجديدة" },
  'profile.ariaConfirm': { en: "Toggle confirm password visibility", ar: "إظهار تأكيد كلمة المرور" },
  'profile.phTelegram': { en: "@yourusername", ar: "@اسم_المستخدم" },
  'profile.ariaDismiss': { en: "Dismiss notification", ar: "إغلاق التنبيه" },
  'profile.ariaCloseRest': { en: "Close rest complete alert", ar: "إغلاق تنبيه انتهاء الراحة" },

  // Admin console: shell, section index and badges
  'admin.badge.admin': { en: "Admin", ar: "إدارة" },
  'admin.subtitle': { en: "Gym Admin Console", ar: "لوحة إدارة الجيم" },
  'admin.sectionIndex': { en: "Section Index:", ar: "فهرس الأقسام:" },
  'admin.sectionsCount': { en: "Sections", ar: "أقسام" },
  'admin.syncAll': { en: "Sync All Data", ar: "مزامنة كل البيانات" },
  'admin.syncingAll': { en: "Syncing All...", ar: "جاري مزامنة الكل..." },
  'admin.fixDb': { en: "Fix DB / SQL Script", ar: "إصلاح قاعدة البيانات / سكربت SQL" },
  'admin.lock': { en: "Lock Panel", ar: "قفل اللوحة" },
  'admin.sec.plans': { en: "Workout Plans", ar: "خطط التمرين" },
  'admin.sec.users': { en: "User Accounts", ar: "حسابات الأعضاء" },
  'admin.sec.logs': { en: "Live Website Activity Logs", ar: "سجل نشاط الموقع المباشر" },
  'admin.sec.security': { en: "Security Logs", ar: "سجلات الأمان" },
  'admin.sec.settingsFavicon': { en: "Security Settings & Favicon", ar: "إعدادات الأمان وأيقونة الموقع" },
  'admin.sec.telegram': { en: "Telegram Bot Alerts", ar: "تنبيهات بوت تيليجرام" },
  'admin.sec.credentials': { en: "Admin Portal Credentials", ar: "بيانات دخول الإدارة" },
  'admin.sec.diagnostics': { en: "Database Diagnostics & Sync", ar: "تشخيص ومزامنة قاعدة البيانات" },
  'admin.sec.tests': { en: "Automated Test Report", ar: "تقرير الاختبارات الآلية" },
  'admin.sec.seo': { en: "SEO", ar: "تحسين محركات البحث" },
  'admin.sec.copy': { en: "Cross-Database Copy", ar: "النسخ بين قواعد البيانات" },
  'admin.badge.gym': { en: "Gym", ar: "جيم" },
  'admin.badge.logs': { en: "Logs", ar: "سجلات" },
  'admin.badge.threats': { en: "Threats", ar: "تهديدات" },
  'admin.badge.settings': { en: "Settings", ar: "إعدادات" },
  'admin.badge.telegram': { en: "Telegram", ar: "تيليجرام" },
  'admin.badge.auth': { en: "Auth", ar: "دخول" },
  'admin.badge.sync': { en: "Sync", ar: "مزامنة" },
  'admin.badge.tests': { en: "Tests", ar: "اختبارات" },
  'admin.badge.meta': { en: "Meta", ar: "ميتا" },
  'admin.badge.copy': { en: "Copy", ar: "نسخ" },
  'admin.h.copy': { en: "Cross-Database Copy", ar: "النسخ بين قواعد البيانات" },
  'admin.h.plans': { en: "Workout Plans & Sheet Assignment", ar: "خطط التمرين وتوزيع الشيتات" },
  'admin.h.users': { en: "Website User Accounts", ar: "حسابات أعضاء الموقع" },
  'admin.sub.users': { en: "User accounts, passwords & access rules", ar: "حسابات الأعضاء وكلمات المرور وقواعد الوصول" },
  'admin.h.logs': { en: "Live Website Activity Logs", ar: "سجل نشاط الموقع المباشر" },
  'admin.sub.logs': { en: "Real-time session auditing & tracking", ar: "تتبّع الجلسات وتدقيقها لحظيًا" },
  'admin.h.security': { en: "Security Settings", ar: "إعدادات الأمان" },
  'admin.sub.security': { en: "Session timeout & access controls", ar: "مهلة الجلسة وضوابط الوصول" },
  'admin.h.favicon': { en: "Website Favicon", ar: "أيقونة الموقع" },
  'admin.sub.favicon': { en: "Browser tab icon customization", ar: "تخصيص أيقونة تبويب المتصفح" },
  'admin.h.credentials': { en: "Admin Portal Credentials", ar: "بيانات دخول لوحة الإدارة" },
  'admin.h.diagnostics': { en: "Database Diagnostics & Sync", ar: "تشخيص ومزامنة قاعدة البيانات" },
  'admin.sub.diagnostics': { en: "Automated table existence & sync checks", ar: "فحص تلقائي لوجود الجداول ومزامنتها" },
  'admin.h.maintenance': { en: "Database Maintenance & Clean", ar: "صيانة قاعدة البيانات وتنظيفها" },
  'admin.sub.maintenance': { en: "Verify & Sync Collections", ar: "التحقق من المجموعات ومزامنتها" },
  'admin.h.tests': { en: "Automated Gym Workout Test Report", ar: "تقرير الاختبارات الآلية للجيم" },
  'admin.h.indexNav': { en: "Section Index Navigation", ar: "التنقل بين الأقسام" },
  'admin.sub.indexNav': { en: "Jump directly to any admin panel section", ar: "انتقل مباشرة إلى أي قسم في لوحة الإدارة" },
  'admin.save.security': { en: "Save Security Settings", ar: "حفظ إعدادات الأمان" },
  'admin.sub.copy': { en: "Store a second database's credentials, test the connection, and copy between it and this one.", ar: "تخزين بيانات قاعدة بيانات ثانية، اختبار الاتصال، والنسخ بينها وبين هذه القاعدة." },
  'admin.sub.seo': { en: "Title, description and share image served with the site", ar: "العنوان والوصف وصورة المشاركة التي تُقدَّم مع الموقع" },
  'admin.seo.help': { en: "These values are written into the page HTML on the server, so search engines and chat previews read them without running the app. A saved change shows up on the next page load.", ar: "هذه القيم تُكتب داخل HTML الصفحة على السيرفر، فتقرأها محركات البحث ومعاينات المحادثات بدون تشغيل التطبيق. التغيير المحفوظ يظهر مع تحميل الصفحة التالي." },
  'admin.seo.pageTitle': { en: "Page title", ar: "عنوان الصفحة" },
  'admin.seo.openSite': { en: "Open the site", ar: "فتح الموقع" },
  'admin.sync.users': { en: "Users", ar: "الأعضاء" },
  'admin.sync.settings': { en: "Settings", ar: "الإعدادات" },
  'admin.sync.workouts': { en: "Workouts", ar: "التمارين" },
  'admin.sync.logs': { en: "Logs", ar: "السجلات" },
  'admin.sync.notices': { en: "Sync Notices:", ar: "ملاحظات المزامنة:" },
  'admin.seo.loading': { en: "loading", ar: "جاري التحميل" },
  'admin.seo.saved': { en: "saved values", ar: "قيم محفوظة" },
  'admin.seo.defaults': { en: "defaults", ar: "القيم الافتراضية" },
  'admin.seo.saving': { en: "Saving…", ar: "جاري الحفظ…" },
  'admin.seo.save': { en: "Save SEO settings", ar: "حفظ إعدادات SEO" },
  'admin.seo.confirmReset': { en: "Confirm reset", ar: "تأكيد الاسترجاع" },
  'admin.seo.reset': { en: "Reset to defaults", ar: "استرجاع الافتراضي" },
  'admin.seo.canonical': { en: "Canonical / og:url", ar: "الرابط الأساسي / og:url" },
  'admin.seo.description': { en: "Description", ar: "الوصف" },
  'admin.seo.shareImage': { en: "Share image URL (1200×630)", ar: "رابط صورة المشاركة (1200×630)" },
  'admin.seo.keywords': { en: "Keywords", ar: "الكلمات المفتاحية" },
  'admin.seo.indexTitle': { en: "Let search engines index the site", ar: "السماح لمحركات البحث بفهرسة الموقع" },
  'admin.seo.indexHint': { en: "Off writes noindex, nofollow", ar: "الإيقاف يكتب noindex, nofollow" },
  'admin.sub.plans': { en: "Upload training sheets and assign them to specific gym members", ar: "ارفع شيتات التمرين ووزّعها على أعضاء محددة في الجيم" },
  'admin.adherence.title': { en: "Coach adherence", ar: "متابعة المدرب" },
  'admin.adherence.onTrack': { en: "on track", ar: "على المسار" },
  'admin.adherence.slipping': { en: "slipping", ar: "متراجع" },
  'admin.adherence.behind': { en: "behind", ar: "متأخر" },
  'admin.adherence.help': { en: "Sets logged in the last 7 days against the sets each member's own plan asks for in a week.", ar: "المجموعات المسجلة في آخر 7 أيام مقابل ما تطلبه خطة كل عضو في الأسبوع." },
  'admin.adherence.nudgeOne': { en: "member needs a nudge.", ar: "عضو يحتاج متابعة." },
  'admin.adherence.nudgeMany': { en: "members need a nudge.", ar: "أعضاء يحتاجون متابعة." },
  'admin.adherence.allGood': { en: "Everyone is on their plan.", ar: "كل الأعضاء ماشيين على خطتهم." },
  'admin.adherence.showing': { en: "Showing", ar: "عرض" },
  'admin.adherence.only': { en: "only", ar: "فقط" },
  'admin.adherence.clear': { en: "Clear", ar: "إلغاء" },
  'admin.adherence.clearAria': { en: "Clear the member filter and show every member", ar: "إلغاء تصفية العضو وإظهار كل الأعضاء" },
  'admin.adherence.tapRow': { en: "Tap a row to filter the rest of this page to that member.", ar: "اضغط على صف لتصفية باقي الصفحة على هذا العضو." },
  'admin.adherence.noMembers': { en: "No members yet", ar: "لا يوجد أعضاء بعد" },
  'admin.col.member': { en: "Member", ar: "العضو" },
  'admin.col.status': { en: "Status", ar: "الحالة" },
  'admin.col.sets7': { en: "7-day sets", ar: "مجموعات 7 أيام" },
  'admin.col.adherence': { en: "Adherence", ar: "الالتزام" },
  'admin.col.planDone': { en: "Plan done", ar: "إنجاز الخطة" },
  'admin.col.lastLogged': { en: "Last logged", ar: "آخر تسجيل" },
  'admin.status.behind': { en: "Behind", ar: "متأخر" },
  'admin.status.slipping': { en: "Slipping", ar: "متراجع" },
  'admin.status.onTrack': { en: "On track", ar: "على المسار" },
  'admin.status.inactive': { en: "Inactive", ar: "غير نشط" },
  'admin.status.noPlan': { en: "No plan", ar: "بدون خطة" },
  'admin.day.never': { en: "never", ar: "أبدًا" },
  'admin.day.today': { en: "today", ar: "اليوم" },
  'admin.day.yesterday': { en: "yesterday", ar: "أمس" },
  'admin.day.agoSuffix': { en: "d ago", ar: " يوم" },
  'admin.plan.one': { en: "plan", ar: "خطة" },
  'admin.plan.many': { en: "plans", ar: "خطط" },
  'admin.plans.totalPlans': { en: "total plans", ar: "إجمالي الخطط" },
  'admin.plans.members': { en: "members", ar: "أعضاء" },
  'admin.plans.filterBy': { en: "Filter by member:", ar: "تصفية حسب العضو:" },
  'admin.plans.allMembers': { en: "All members", ar: "كل الأعضاء" },
  'admin.plans.closeUploader': { en: "Close uploader", ar: "إغلاق الرفع" },
  'admin.plans.uploadAssign': { en: "Upload & assign sheet", ar: "ارفع ووزّع الشيت" },
  'admin.plans.updatingFor': { en: "Updating existing plan for", ar: "تحديث الخطة الحالية لـ" },
  'admin.plans.updatingHint': { en: "upload a revised sheet to merge updates while preserving all saved member logs.", ar: "ارفع شيت معدّل لدمج التحديثات مع الحفاظ على كل سجلات الأعضاء." },
  'admin.plans.uploadIntro': { en: "Upload an Excel / CSV / PDF sheet and assign it to a member, or select an existing plan below to update it cleanly.", ar: "ارفع شيت Excel أو CSV أو PDF ووزّعه على عضو، أو اختر خطة موجودة بالأسفل لتحديثها بشكل نظيف." },
  'admin.plans.coachBadge': { en: "Coach", ar: "المدرب" },
  'admin.plans.member': { en: "Member:", ar: "العضو:" },
  'admin.plans.exercises': { en: "exercises", ar: "تمرين" },
  'admin.plans.updated': { en: "Updated", ar: "محدّث" },
  'admin.plans.created': { en: "Created", ar: "أُنشئ" },
  'admin.plans.closeEditor': { en: "Close Editor", ar: "إغلاق المحرر" },
  'admin.plans.updateSheet': { en: "Update Sheet", ar: "تحديث الشيت" },
  'admin.plans.reUpload': { en: "Re-Upload", ar: "إعادة رفع" },
  'admin.plans.updateFor': { en: "Update Sheet for", ar: "تحديث الشيت لـ" },
  'admin.plans.preserves': { en: "Preserves Saved Member Data", ar: "مع الحفاظ على بيانات الأعضاء المحفوظة" },
  'admin.plans.updateHint': { en: "Modify exercises, sets, reps, supersets, video links or import an updated sheet file without erasing logged sets.", ar: "عدّل التمارين أو المجموعات أو التكرارات أو السوبر سِت أو روابط الفيديو، أو استورد شيت محدّث بدون مسح المجموعات المسجلة." },
  'admin.plans.importFile': { en: "Import Updated File", ar: "استيراد ملف محدّث" },
  'admin.security.help': { en: "Configure auto-logout timers to log users (including admin) out automatically after a specific period of inactivity for enhanced privacy.", ar: "اضبط مؤقتات الخروج التلقائي لتسجيل خروج المستخدمين (بمن فيهم الإدارة) تلقائيًا بعد فترة خمول محددة لحماية أكبر." },
  'admin.security.autoLogout': { en: "Auto-Logout on Inactivity", ar: "الخروج التلقائي عند عدم النشاط" },
  'admin.security.autoLogoutHint': { en: "Enable automatic session termination", ar: "تفعيل إنهاء الجلسة تلقائيًا" },
  'admin.security.idleMinutes': { en: "Screen Inactivity Waiting Time (Minutes)", ar: "مدة خمول الشاشة (بالدقائق)" },
  'admin.security.idlePlaceholder': { en: "e.g. 15", ar: "مثال: 15" },
  'admin.security.locksAfter': { en: "Screen will automatically lock after", ar: "سيتم قفل الشاشة تلقائيًا بعد" },
  'admin.security.minute': { en: "minute", ar: "دقيقة" },
  'admin.security.minutes': { en: "minutes", ar: "دقيقة" },
  'admin.security.ofInactivity': { en: "of inactivity.", ar: "من عدم النشاط." },
  'admin.security.cooldownTitle': { en: "Login Cooldown & Anti-Brute-Force Waiting Time", ar: "مدة الانتظار بعد المحاولات الفاشلة" },
  'admin.security.cooldownHint': { en: "Control lockout duration after incorrect passwords", ar: "التحكم في مدة القفل بعد كلمات المرور الخطأ" },
  'admin.security.maxAttempts': { en: "Max Failed Attempts", ar: "أقصى عدد محاولات فاشلة" },
  'admin.security.lockoutAfter': { en: "Lockout triggers after", ar: "يبدأ القفل بعد" },
  'admin.security.badPasswords': { en: "bad passwords.", ar: "محاولات خاطئة." },
  'admin.security.lockoutSeconds': { en: "Lockout Waiting Time (Seconds)", ar: "مدة القفل (بالثواني)" },
  'admin.security.cooldownLabel': { en: "Screen waiting cooldown:", ar: "مدة انتظار الشاشة:" },
  'admin.security.twoFaTitle': { en: "Google Authenticator (2FA / TOTP)", ar: "Google Authenticator (2FA / TOTP)" },
  'admin.security.twoFaHint': { en: "RFC 6238 Two-Factor Protection", ar: "حماية ثنائية وفق RFC 6238" },
  'admin.security.configure2fa': { en: "Configure 2FA", ar: "ضبط المصادقة الثنائية" },
  'admin.security.twoFaHelp': { en: "Generate QR codes, secret backup keys & single-use recovery codes to safeguard admin accounts from unauthorized logins.", ar: "أنشئ رموز QR ومفاتيح احتياطية وأكواد استرداد لمرة واحدة لحماية حسابات الإدارة من الدخول غير المصرح." },
  'admin.favicon.help': { en: "Upload an image to customize the tab icon shown in visitors' browsers. We automatically compress it for optimal loading speed.", ar: "ارفع صورة لتخصيص أيقونة التبويب التي تظهر في متصفحات الزوار. نضغطها تلقائيًا لتحميل أسرع." },
  'admin.favicon.preview': { en: "Browser Preview", ar: "معاينة المتصفح" },
  'admin.favicon.uploading': { en: "Compressing and uploading...", ar: "جاري الضغط والرفع..." },
  'admin.favicon.upload': { en: "Upload custom favicon", ar: "ارفع أيقونة مخصصة" },
  'admin.favicon.drop': { en: "Drag & drop image, or click to browse", ar: "اسحب الصورة وأفلتها، أو اضغط للاختيار" },
  'admin.tg.title': { en: "Telegram & Security Hub", ar: "مركز تيليجرام والأمان" },
  'admin.tg.active': { en: "Active 🟢", ar: "مفعّل 🟢" },
  'admin.tg.disabled': { en: "Disabled ⚪", ar: "موقوف ⚪" },
  'admin.tg.users': { en: "Users", ar: "مستخدم" },
  'admin.tg.verified': { en: "Verified 🟢", ar: "موثّق 🟢" },
  'admin.tg.pending': { en: "Pending ⏳", ar: "قيد الانتظار ⏳" },
  'admin.tg.inbound': { en: "Inbound Msgs", ar: "رسالة واردة" },
  'admin.tg.subtitle': { en: "Strict whitelist access control, 1-to-1 profile isolation, live sender detection & security alerts", ar: "تحكم صارم بقائمة المسموح لهم، عزل ملف كل مستخدم، كشف المرسلين لحظيًا وتنبيهات أمان" },
  'admin.tg.diagTitle': { en: "Run end-to-end bot connection audit, API key check, and ping test", ar: "تشغيل فحص كامل لاتصال البوت والتحقق من مفتاح الواجهة واختبار الاستجابة" },
  'admin.tg.diagnostics': { en: "🔍 Run Bot Diagnostics", ar: "🔍 تشغيل تشخيص البوت" },
  'admin.tg.broadcast': { en: "Bot Broadcast", ar: "بث البوت" },
  'admin.tg.guideTitle': { en: "Telegram Bot Setup & Access Guide:", ar: "دليل إعداد بوت تيليجرام والوصول:" },
  'admin.tg.guideSub': { en: "Step-by-step connection", ar: "الاتصال خطوة بخطوة" },
  'admin.tg.step1': { en: "Get Bot Token", ar: "احصل على توكن البوت" },
  'admin.tg.step2': { en: "Strict Whitelist Access", ar: "وصول بقائمة مسموح صارمة" },
  'admin.tg.step3': { en: "1-to-1 Isolated Data & Alerts", ar: "بيانات وتنبيهات معزولة لكل مستخدم" },
};

export function readStoredLang(): Lang {
  try {
    const raw = (typeof localStorage !== 'undefined' ? localStorage.getItem(LANG_STORAGE_KEY) : null) || '';
    return raw === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

export function storeLang(lang: Lang) {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // storage can be unavailable in private mode; the toggle still works for the session
  }
}

export const isRtl = (lang: Lang) => lang === 'ar';

/** Dates in the console: Arabic month names with a 12-hour clock and ص/م, Latin digits kept. */
export function formatDateTime(lang: Lang, value: string | number | Date, withTime = true): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    month: 'short',
    day: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: true } : {}),
  });
}

/** Mirrors the whole document, so every `dir`-aware style and the browser follow along. */
export function applyDocumentLang(lang: Lang) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.documentElement.dir = isRtl(lang) ? 'rtl' : 'ltr';
}

export function translate(lang: Lang, key: string): string {
  const entry = strings[key];
  if (!entry) return key;
  return entry[lang] || entry.en;
}
