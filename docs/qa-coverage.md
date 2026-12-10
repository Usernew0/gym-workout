# QA coverage and release notes

The starter checklist is in `server/testCaseSeeds.json`. Manual status starts at Untested, even for a flow seen during a previous browser audit. Use staging and disposable accounts, plans, copy destinations, notification recipients and settings. A code review, a browser preview with fixtures and a live behavioral check are three different kinds of evidence.

## Coverage matrix

IDs are the keys created on the initial seed. Run the cases in the named environment. A case documented below has **not** been executed by this inventory pass. All seeded case statuses are Untested. The separate historical browser tag remains only on earlier observed flows. Local harnesses use synthetics, never production access-negative requests or real member data.

| Area | Existing seed IDs | Residual coverage or release dependency |
| --- | --- | --- |
| auth | `tc_001`, `tc_002`, `tc_003`, `tc_004`, `tc_005`, `tc_006`, `tc_007`, `tc_008`, `tc_009`, `tc_010`, `tc_011`, `tc_012`, `tc_013`, `tc_091` | Disposable bot/chat required for alert delivery. Expiry and admin-managed enrollment do not each have a distinct end-to-end fixture. |
| member | `tc_014`, `tc_015`, `tc_016`, `tc_017`, `tc_018`, `tc_019`, `tc_020`, `tc_021`, `tc_022`, `tc_023`, `tc_024`, `tc_025`, `tc_026`, `tc_027`, `tc_028`, `tc_029`, `tc_030` | The navigation grid covers all six screens. Slow/error transitions and native keyboard now have `tc_119`–`tc_120`; execution remains open. |
| progress | `tc_031`, `tc_032`, `tc_033`, `tc_034`, `tc_035`, `tc_036`, `tc_037`, `tc_038` | The active/historic session case is documented, not executed; date/locale and empty-trend permutations are not enumerated separately. |
| panel | `tc_039`, `tc_040`, `tc_041`, `tc_042`, `tc_043`, `tc_044`, `tc_045`, `tc_046`, `tc_047`, `tc_048`, `tc_049`, `tc_050`, `tc_051`, `tc_052`, `tc_053`, `tc_054`, `tc_055`, `tc_056`, `tc_057`, `tc_058`, `tc_059`, `tc_060`, `tc_092` | All sections have functional cases or grouped state checks; saved/error states in credentials, Telegram and SEO now have `tc_121`–`tc_123`; see execution notes below. |
| api | `tc_061`, `tc_062`, `tc_063`, `tc_064`, `tc_065`, `tc_066`, `tc_067`, `tc_068`, `tc_069`, `tc_070`, `tc_071`, `tc_072`, `tc_073`, `tc_074`, `tc_075`, `tc_076`, `tc_077`, `tc_078`, `tc_079`, `tc_080`, `tc_081` | `tc_124` provides the parameterized role checklist; the full matrix is not automated. Individual Telegram failure paths and status/envelope validation across all proxy actions remain open. |
| security | `tc_082`, `tc_093`, `tc_094` | Staging policy metadata is still required for live grants. `tc_125` covers the separate storage policy review. No current frontend caller of the storage helper was found. |
| data | `tc_083`, `tc_084`, `tc_085`, `tc_086`, `tc_087`, `tc_088`, `tc_089`, `tc_090` | Copy branches need disposable Firebase and Supabase targets. `tc_126`–`tc_127` cover expiry and restore recovery. See local proof below. |

### Added executable cases

| Flow group | Case ID | Scenario | Environment | Execution |
| --- | --- | --- | --- | --- |
| Auth | `tc_095` | Use a recovery code during 2FA sign-in | Staging | Untested |
| Auth | `tc_096` | Current-password check returns a verdict | Local + staging | Untested |
| Auth | `tc_097` | Reset request alerts the staging admin | Staging with test bot | Untested |
| Member screens | `tc_098` | Member navigation stays usable at phone and desktop widths | Local fixture or staging | Untested |
| Member screens | `tc_099` | Member empty screens show an intentional state | Local fixture or staging | Untested |
| Member screens | `tc_100` | Loading and failed upload are distinct | Local fixture | Untested |
| Member screens | `tc_101` | Workout export matches the preview | Local fixture or staging | Untested |
| Member screens | `tc_102` | Profile save and weight errors do not look successful | Local fixture | Untested |
| Member screens | `tc_103` | Active and historic sessions keep distinct labels | Local fixture or staging | Untested |
| Admin panel | `tc_104` | Admin dashboard empty sections and saved records | Local fixture | Untested |
| Admin panel | `tc_105` | Diagnostics and QA handle delayed and failed responses | Local fixture | Untested |
| Admin panel | `tc_106` | Single-table and bulk sync report their outcomes | Staging only | Untested |
| Telegram & scheduler | `tc_107` | Telegram text and document reach the disposable chat | Staging with test bot | Untested |
| Telegram & scheduler | `tc_108` | Captured senders and updates agree with the staging webhook | Staging with test bot | Untested |
| Telegram & scheduler | `tc_109` | Telegram command sync updates only the staging bot | Staging with test bot | Untested |
| Telegram & scheduler | `tc_110` | Scheduler processes due, future, cancelled and stale timers | Staging with test bot | Untested |
| Supabase proxy | `tc_111` | Proxy reads saved fixtures with the expected role scope | Local contract + staging | Untested |
| Supabase proxy | `tc_112` | Insert and upsert preserve the expected fixture count | Staging only | Untested |
| Supabase proxy | `tc_113` | Delete removes only the intended staging fixture | Local contract + staging | Untested |
| Data copy | `tc_114` | Copy skip and overwrite modes diverge on an existing fixture | Staging only | Untested |
| Data copy | `tc_115` | Interrupted copy resumes from its recorded progress | Staging only | Untested |
| Data copy | `tc_116` | A failed copy target is visible before a retry | Staging only | Untested |
| Database rules | `tc_117` | Review private operational data access | Repository + staging metadata | Untested |
| Database rules | `tc_118` | Member background upload and removal persist | Staging only | Untested |

The suggestions queue does not observe unlogged actions, event keys outside its allowlist, or entries beyond the latest 200. Session edits and deletes currently do not emit those audit entries.

The mobile Sections drawer and case controls were exercised at 348px and 390px in Chrome in both languages against synthetic UI data. No action in the expanded row was covered. This verifies the panel layout, not server or database behavior.

## What changed in the automated report

- Firestore: one write/read/delete of a unique scratch record replaces the old connectivity flag and the separate scratch probe.
- Supabase: one row-free query per required app table replaces the ping, schema inventory, and cached secrets probe. A reachable table is not proof of synchronization, login health, or deployed role grants.
- Telegram: one saved-config check replaces the overlapping token/whitelist and server config checks. It reports whether token and chat are set and whether profile auto-sync is explicitly off. It does not claim whitelist enforcement or send a message.
- Browser fetch: removed the function-exists check. The account response check makes a real request; the server bundle check retrieves the HTML and actual JavaScript asset.
- FileReader: a disposable Blob round trip replaces feature detection. It does not prove worksheet import or PDF export.
- Browser notifications: reports Warning with permission information; it cannot report delivery unless someone actually sees a notification.
- Accounts, plans and admin registry: check observable structure only. Missing, unreadable, empty or malformed results do not pass. No credential contents belong in the report.
- TOTP: a published fixture replaces relying only on self-verification. Recovery code generation checks output format and distinctness, not single use.
- Layout: checks the current page width and QA controls, plus fixed-header placement and visibility. It does not claim all screen widths or tabs were checked.
- Activity and sessions: exact scratch event readback and cleanup; synthetic claims must match after signing and verification. This does not claim live user sign-in or revocation was tested.

## Release verification

The Supabase target must have the table from `supabase_test_cases_migration.sql` before copying. No migration is run by the app. Verify a real Firebase and Supabase round trip against disposable destinations and verify the admin-only endpoints in staging; a browser preview cannot establish those results.

## Remaining flows, parameterized cases

| Seed | What to run | Where | Execution status |
| --- | --- | --- | --- |
| `tc_119` | Each row of the member screen matrix below | Local browser fixture, English and Arabic | Untested |
| `tc_120` | Workout and Profile with the native keyboard | Physical iOS Safari and Android Chrome | Untested |
| `tc_121` | Admin credential save, failed save and retry | Local browser fixture, then staging for both stores | Untested. Code review found the edit handler can show success after the save helper catches an error. |
| `tc_122` | Telegram save, missing recipient and failure/retry | Local fixtures first; disposable Telegram bot/chat for delivery | Untested |
| `tc_123` | SEO defaults, override, failed read/save/reset and retry | Local handler or isolated preview; deployed cache behavior needs staging | Successful handler/HTML path checked locally; failed UI paths untested. Code review found the read helper returns defaults as success on a database error. |
| `tc_124` | Each applicable role and supported action in the role matrix | Local handlers first; configured staging for the rest | Test Case gates and anonymous Supabase/session exercised locally; full matrix untested. |
| `tc_125` | Media bucket policy and grants from metadata | Repository review plus read-only staging policy metadata | Repository SQL reviewed; deployed policy and approved access contract unverified. |
| `tc_126` | Expired restore and retention cleanup | Disposable Firestore emulator | Covered by local handler smoke. |
| `tc_127` | Restore replay, resume and one write fault | Disposable Firestore emulator; browser fault fixture | Cursor replay and resume covered locally. UI error and middle-write recovery are still untested. |

### Member screen matrix

Use an isolated browser with a fresh disposable member. Seed one known plan with a loggable set, one existing weight, one completed session, a nonempty profile and a valid worksheet. For each row, delay the app's existing fixture response 2–3 seconds, then rerun with its failure or offline fixture, then restore a working response. Capture the screen after each change and check saved data after reload. For load errors without a retry control, restore the fixture and reopen/reload the view. Never mark a failed load as an intentional empty state. On save actions, freeze the request before the write so the failure fixture cannot create a record. In staging, use test data only.

استخدم متصفح معزول وعضو تجريبي جديد. جهّز خطة فيها مجموعة للتسجيل ووزن محفوظ وتمرين مكتمل وبروفايل فيه بيانات وملف تمارين سليم. لكل صف أخّر رد العملية ثانيتين أو ثلاثة، وبعدها كرر بخطأ تجريبي أو بدون اتصال، وبعدين رجّع الرد السليم. صوّر الشاشة في كل حالة وراجع البيانات بعد الريفريش. لو زر إعادة المحاولة مش موجود لخطأ قراءة، رجّع الاتصال وافتح الشاشة تاني أو اعمل ريفريش. ما تعتبرش فشل القراءة شاشة فاضية سليمة. في عمليات الحفظ خلّي الخطأ يحصل قبل الكتابة عشان مافيش سجل تجريبي يتعمل بالخطأ. استخدم بيانات تجريبية بس.

| Screen / الشاشة | Operation and observable result (EN) | العملية والنتيجة اللي تراجعها (AR) |
| --- | --- | --- |
| Dashboard / الرئيسية | Delay the plan/feed load on a fresh sign-in. Pending does not present the account as having no data. Fail the read, then reload with the fixture restored. The original plan summary appears and the failure never changes the stored plan. | أخّر تحميل الخطة أو ملخص التمرين بعد دخول جديد. وقت التحميل الحساب ما يظهرش كأنه بدون بيانات. اعمل خطأ قراءة، رجّع الرد السليم واعمل ريفريش. ملخص الخطة الأصلية يظهر والخطة المحفوظة ما تتغيرش. |
| Workouts / التمارين | Log one edit to the known set while the write is delayed, then fail the write. Saved state must not advance on failure. Restore the fixture, retry once and reload to confirm only the intended set changed. | عدّل المجموعة المعروفة مع تأخير الحفظ، وبعدها جرّب كتابة فاشلة. حالة الحفظ ما تتغيرش مع الفشل. رجّع الرد السليم وجرّب مرة واعمل ريفريش. المجموعة المطلوبة بس هي اللي تتغير. |
| Weight / الوزن | Add one dated weight, delay the write and fail it. The graph and last saved value must not show a failed save as committed. Retry once, reload and confirm exactly one new weight entry. Delete it afterward. | ضيف وزن بتاريخ محدد مع تأخير وبعدها فشل الحفظ. الرسم وآخر وزن محفوظ ما يظهروش التعديل الفاشل على إنه اتحفظ. جرّب مرة بعد رجوع الخدمة واعمل ريفريش وراجع إن فيه سجل جديد واحد بالضبط. امسحه بعدها. |
| Upload / رفع ملف | Use a delayed worksheet read, then a corrupt copy and finally the valid file. Loading and parse failure look distinct; the failing file never replaces the current plan. Confirm the valid file previews and requires the normal save/confirm flow before changes. | جرّب قراءة ملف متأخرة، وبعدها نسخة تالفة وبعدين الملف السليم. الانتظار يختلف عن الخطأ. الملف التالف ما يبدلش الخطة الحالية. السليم يظهر في المعاينة ويحتاج الحفظ أو التأكيد العادي قبل التعديل. |
| Progress / التقدم | Delay the completed session history load, then fail it. Do not present the failure as a confirmed empty history. Restore the read and reopen; the known session and its trend counts return. | أخّر قراءة سجل التمارين المكتملة، وبعدها خلّيها تفشل. الخطأ ما يظهرش على إنه مافيش تمارين. رجّع القراءة وافتح الشاشة تاني؛ التمرين المعروف وأعداده يرجعوا في السجل والرسم. |
| Profile / البروفايل | Change a display field, delay Save and fail the write. No success indicator or persisted change. Fix the fixture, retry and reload; the field now shows the new value. Restore the original value. | غيّر حقل ظاهر، أخّر الحفظ وخلّي الكتابة تفشل. مافيش علامة نجاح أو تغيير محفوظ. رجّع الرد السليم وجرّب تاني واعمل ريفريش؛ القيمة الجديدة تظهر. رجّع القيمة الأصلية. |

### Endpoint role matrix

Run from test accounts with ordinary app inputs. Capture route/action, role, expected/actual HTTP and response shape, and before/after fixture records. Use the normal client request shape and endpoints in `vercel.json`. A public response is not proof an authenticated operation worked. For an admin-only feature, send the same valid disposable request once per role to check the ordinary 401/403/allowed contract; do not alter owner IDs or session claims. If an allowed action needs a database or connected service, record Blocked when the fixture is missing. Where no numeric HTTP status is specified below, verify the nominal success response with valid prerequisites and record the observed status. Reset fixtures between mutations; do not run production denial/write requests.

شغّل الطلبات العادية من حسابات تجريبية وبنفس البيانات اللي التطبيق بيبعتها. سجل المسار والعملية والدور والكود المتوقع والفعلي وشكل الرد والبيانات قبل وبعد. المسارات موجودة في `vercel.json`. رد عام ناجح مش دليل إن عملية خاصة اشتغلت. في عمليات الأدمن استخدم نفس الطلب التجريبي الصحيح مرة لكل دور عشان تتأكد من 401 أو 403 أو النجاح، من غير تغيير معرفات الملكية أو بيانات الجلسة. العملية اللي محتاجة قاعدة بيانات أو خدمة مش متاحة تتسجل متوقفة. لو مافيش كود محدد، راجع النجاح مع الشروط الصحيحة وسجل الكود الفعلي. رجّع البيانات التجريبية بين العمليات، من غير اختبارات رفض أو كتابة على الإنتاج.

| Route/actions | Fixture and expected roles (EN) | البيانات والأدوار المتوقعة (AR) |
| --- | --- | --- |
| Public HTML and `/api/auth/{login,verify-2fa,password-reset-request}` | Anonymous: rendered shell; login with seeded credentials returns a session or 2FA challenge; complete that challenge with its own code; reset accepts a test username without confirming it exists. Use a disposable bot for actual alert delivery. | زائر: الصفحة العامة ترجع HTML؛ الدخول ببيانات الحساب التجريبي يرجع جلسة أو خطوة تحقق؛ كمّلها بالكود بتاعها؛ طلب الاسترجاع يقبل اسم تجريبي من غير ما يكشف لو مسجل. وصول التنبيه يحتاج بوت تجريبي. |
| `/api/auth/{session,check-password,change-password,2fa-setup,logout-all}` | Anonymous 401 when configured. Member/admin: normal session check, password verdict/change, setup and logout with their own fixture. For logout and password change, confirm the old session ends via a new normal session check. Use a fresh account or restore credentials between cases. | الزائر 401 لو الخدمة متظبطة. العضو والأدمن يراجعوا الجلسة والباسورد ويغيروه ويضبطوا التحقق ويسجلوا الخروج بحساباتهم التجريبية. بعد تغيير الباسورد أو الخروج اختبر الجلسة القديمة بطلب جلسة عادي. جهّز حساب جديد أو رجّع بيانات الدخول بين الحالات. |
| SEO dispatcher: `account-list`, `account-save`, `activity-log-create` | Anonymous 401. Member sees/saves only the signed-in account and can append its own activity. Admin sees both accounts and may save a disposable account or append fixture activity. Check listed rows contain no password or 2FA secret values. | الزائر 401. العضو يعرض ويحفظ حسابه ويسجل نشاطه. الأدمن يشوف الحسابين ويقدر يحفظ حساب تجريبي أو يسجل نشاط. اعرض إن البيانات الراجعة مافيهاش باسورد أو أسرار تحقق. |
| SEO dispatcher: `get/save/reset`, `account-delete`, `admin-setting-save/delete`, `activity-log-list`, `plan-scratch-create/delete`, `plan-repair` | Anonymous 401; member 403; admin has access with valid fixture. Use a saved SEO title, disposable member/setting, fixture log and scratch plan. For plan repair use normal read-only inspection first; clean up only scratch records. | الزائر 401؛ العضو 403؛ الأدمن يقدر ينفذ مع بيانات صحيحة. استخدم عنوان SEO محفوظ وعضو وإعداد ونشاط وخطة تجريبية. في إصلاح الخطة ابدأ بالفحص العادي للقراءة فقط وما تمسحش إلا السجلات التجريبية. |
| SEO dispatcher: `test-case-{list,save,delete,suggestions,approve-suggestion,quick-check}` | Anonymous 401; member 403; admin with one disposable case and one allowlisted event. Read the seeded list, save/edit/delete, review and explicitly approve the pending suggestion, then check timed results with service gaps shown as non-passes. | الزائر 401؛ العضو 403؛ الأدمن مع حالة تجربة وحدث مسموح. اعرض القائمة وعدّل واحذف الحالة، راجع الاقتراح المنتظر ووافق عليه صراحةً، وبعدين راجع نتائج الفحص والمدد. الخدمة الناقصة ما تتسجلش ناجحة. |
| SEO dispatcher: `dbcopy-target-{list,save,test,delete}`, `dbcopy-dry-run`, `dbcopy-run`, `dbcopy-run-{list,delete}`, `dbcopy-snapshot-{create,list,delete}`, `dbcopy-restore`, `dbcopy-cleanup` | Anonymous 401; member 403; admin can use normal copy and snapshot controls with a second disposable project. Compare the destination, check restore confirmations and remove only fixture runs/targets afterward. See `tc_114`–`tc_116` and `tc_126`–`tc_127`. | الزائر 401؛ العضو 403؛ الأدمن يقدر يستخدم أدوات النسخ واللقطات مع مشروع تجريبي تاني. قارن الوجهة وراجع تأكيد الاسترجاع وبعدها امسح سجلات ووجهات التجربة بس. راجع الحالات المذكورة. |
| `/api/supabase` `status`, `check_tables`, `select`, `insert`, `upsert`, `delete` | Anonymous status exposes only `configured`; other actions 401. Member status omits key source; `check_tables` is 403. Member reads own plan and profile rows only, receives empty admin settings/activity results, and can write/delete their own permitted fixture rows. Admin manages staging fixtures. Verify both the HTTP code and `success`/`configured` where returned. Use `tc_111`–`tc_113` with a configured staging project. | الزائر يشوف `configured` بس في الحالة والعمليات التانية 401. حالة العضو ما تعرضش مصدر المفتاح و`check_tables` يرجع 403. العضو يقرأ خطته وبروفايله بس؛ قراءة إعدادات الأدمن والنشاط ترجع فاضية؛ يقدر يعدّل ويحذف السجلات التجريبية المسموحة بتاعته. الأدمن يدير بيانات الاختبار. راجع الكود وحقول النتيجة واستخدم الحالات المذكورة في مشروع متظبط. |
| `/api/telegram/{send,test,send-document,senders,updates}` and Telegram admin `get-me`, `webhook-set/info/delete`, `commands-sync` | Anonymous 401 for valid method. Member can send to their linked test chat; admin can send to the configured disposable chat. The rest are admin-only; member 403. Compare test chat receipt, sender list, webhook info and command list as applicable. Restore the disposable bot configuration. | الزائر 401 مع الطريقة الصحيحة. العضو يبعت للشات التجريبي المتربط بحسابه، والأدمن يبعت للشات التجريبي المتظبط. باقي العمليات للأدمن والعضو 403. راجع الرسالة اللي وصلت وقائمة المرسلين والويبهوك والأوامر حسب العملية. رجّع إعدادات البوت التجريبي. |
| `/api/telegram/webhook` | Service call only: use an actual update sent by the connected disposable bot to the isolated service, verify expected acknowledgment and one visible effect. Review receipt/deduplication in staging. No synthetic secret guessing or forged updates. | مسار للخدمة: استخدم رسالة فعلية من البوت التجريبي المتصل بالبيئة المعزولة. راجع رد الاستلام وإن النتيجة ظهرت مرة واحدة. راجع الاستلام ومنع التكرار في بيئة الاختبار، من غير تخمين أسرار أو تزوير رسائل. |
| `/api/rest-timer/{schedule,cancel,tick}` | Anonymous browser without scheduler authorization 401 when the database is available. Member/admin can schedule and cancel an alert using their own linked fixture. Check a normal signed-in tick and the configured staging scheduler tick with a due test alert; `tc_110` covers delivery, future/stale/cancelled states. Despite its comment, the current handler accepts any authenticated session for tick; confirm the intended role before treating that as policy. | الزائر من المتصفح بدون صلاحية المجدول 401 لما القاعدة متاحة. العضو والأدمن يقدروا يحددوا ويلغوا تنبيه على حسابهم التجريبي المتربط. راجع تشغيل `tick` بجلسة عادية ومن مجدول الاختبار مع تنبيه مستحق. الحالة المذكورة تغطي التوصيل والحالات الباقية. الكود الحالي بيقبل أي جلسة مسجلة لعملية `tick` رغم التعليق؛ راجع الدور المطلوب قبل اعتباره سياسة نهائية. |

### Storage and snapshot fixtures

- Storage: The repository SQL creates a public `media-uploads` bucket, with bucket-id predicates in named SELECT, INSERT and DELETE policies. The latter two names mention authentication, but those definitions do not specify a role or ownership predicate. Confirm actual role targets, policies and table grants through read-only staging metadata before reaching a conclusion about deployed access. No current app caller of the storage helper was found; the profile background case is separate.
- التخزين: SQL في المشروع بيعمل مساحة `media-uploads` عامة، وفيه شروط على اسم المساحة للقراءة والإضافة والحذف. اسمي الإضافة والحذف بيقولوا إنها للي سجل دخول، لكن تعريفاتهم مافيهاش تحديد دور أو شرط ملكية. راجع الأدوار والسياسات وصلاحيات الجدول المنشورة للقراءة فقط قبل الحكم. ما اتلاقاش استدعاء حالي للمساعد من التطبيق، وخلفية الحساب حالة منفصلة.
- Snapshot: Seed three known `workoutPlans` or `testCases` documents in an otherwise isolated project. Snapshot it, change all three and add a later record. Use one-record batches for replay/resume. For expiry/retention, use ISO strings in `dbCopySnapshots.expiresAt` and `dbCopyRuns.updatedAt` (example ages: expired yesterday, future tomorrow; old 8 days, recent yesterday). Inject a single temporary failure on the middle destination write only in the isolated fixture. Restore rejects the entire expired snapshot before writes. When a middle write fails, a later success may advance the cursor past it; do not resume from that cursor. The UI stops on `success:false`; retry from the beginning or a known safe cursor and read all four documents. No snapshot or log should include real credentials.
- اللقطة: جهّز ثلاثة سجلات معروفة في `workoutPlans` أو `testCases` في مشروع معزول فاضي. خد لقطة وعدّل الثلاثة وضيف سجل بعد اللقطة. جرّب دفعات بسجل واحد عشان التكرار والاستكمال. اكتب التواريخ بصيغة ISO في حقول انتهاء اللقطة وتحديث عملية النسخ (أمس للمنتهية، بكرة للسارية، من ٨ أيام للقديمة، وأمس للحديثة). في التجربة اعمل خطأ مؤقت في كتابة السجل الأوسط بس. اللقطة المنتهية مرفوضة كلها قبل الكتابة. لو الكتابة فشلت في النص واللي بعدها نجحت، المؤشر ممكن يعدّي السجل الفاشل؛ ما تستخدموش للاستكمال. اللوحة بتوقف لو `success:false`. أعد من البداية أو من مؤشر آمن واقرأ السجلات الأربعة. بيانات الدخول الحقيقية ممنوعة في اللقطات والتقرير.

### Executed on the local Firestore emulator

With a fresh loopback Firestore emulator on `127.0.0.1:8090` and the built app shell (`npm run build`), run:

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8090 npx tsx scripts/qa-emulator-proof.ts
```

Use `firebase emulators:start --only firestore --project demo-gym-test` in a separate terminal, or an equivalent local emulator. The smoke uses two randomly named synthetic projects, generated credentials and a loopback-only fetch guard. Stop the disposable emulator when finished. Its deliberately permissive emulator rules are not deployed policy evidence.

The local smoke invoked the actual serverless handlers directly and asserted Firestore records: 127 starters, CRUD, confirmation and duplicate handling for suggestions, limited audit metadata, normal role gates for six QA actions, and scratch deletion. It verified a saved SEO title in the generated HTML and a reset to defaults, without testing Vercel routing or caching. The Firebase-to-Firebase copy preserved the 127 starter records, an approved case and the seed marker; this did not verify Supabase or `user_secrets`. It also checked 30-day snapshot TTL, refusal before any expired restore write, finished-run retention, lost-response replay, cursor resume and preservation/reporting of records outside the snapshot. The synthetic setup does not verify real sign-in or deployed grants. These local results do not update the status of cases seeded into the admin panel.

### What still needs an isolated deployed environment

An isolated deployed URL for this branch was not identified. The local workspace has no Vercel project binding, and GitHub's public deployments/environments lists returned no entries. This does not rule out a private Vercel preview. To finish deployed checks: an approved preview or staging URL running the branch, explicit confirmation it uses non-production Firestore and Supabase (including a disposable copy destination with the required table), seeded credentials for admin and members, read-only policy evidence plus the intended media access rules, and a dedicated Telegram bot/chat. The previously checked-in Firestore emulator suffices for Firebase server handler behavior, not Supabase, remote roles or Telegram delivery. The physical keyboard, injected member-screen faults, admin failure branches and injected middle-write restore remain manual work.
