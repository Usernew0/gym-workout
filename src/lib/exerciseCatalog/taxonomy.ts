/**
 * Body and movement vocabulary shared by the anatomy map and the exercise reference.
 *
 * Two levels say where a working set is attributed:
 *   - `MuscleId` is the coarse level the map launches on (chest, back, quads...).
 *   - `RegionId` is a part of one muscle (chest-upper, back-lats, delt-rear...).
 *     Every region belongs to exactly one muscle; `REGION_BY_ID` is built from that.
 *
 * An exercise also carries an `angle` (the direction resistance comes from relative
 * to the torso) and a `pattern` (press, fly, row, curl...). The reference groups by
 * muscle, then region, then angle, which is the split the member asked for
 * ("chest, with each of its angles").
 *
 * Data only, no imports: the browser, the server and the proof script read the same
 * vocabulary. The bilingual labels live here because the vocabulary is data, not
 * screen copy, so no screen can render a half-translated muscle name. `labelKey` is
 * there too, for screens that would rather route through t().
 */

export const MUSCLE_IDS = [
  'chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms',
  'core', 'glutes', 'quads', 'hamstrings', 'calves', 'traps', 'adductors', 'neck',
] as const;
export type MuscleId = (typeof MUSCLE_IDS)[number];

export const REGION_IDS = [
  'chest-upper', 'chest-mid', 'chest-lower',
  'back-lats', 'back-upper', 'back-lower',
  'delt-front', 'delt-side', 'delt-rear',
  'biceps-long', 'biceps-short', 'biceps-brachialis',
  'triceps-long', 'triceps-lateral', 'triceps-medial',
  'forearm-flexors', 'forearm-extensors',
  'core-rectus', 'core-obliques', 'core-deep',
  'glute-max', 'glute-medius',
  'quad-rectus', 'quad-vastus-lateralis', 'quad-vastus-medialis',
  'ham-biceps-femoris', 'ham-semitendinosus',
  'calf-gastrocnemius', 'calf-soleus',
  'trap-upper', 'trap-mid', 'trap-lower',
  'adductors', 'neck',
] as const;
export type RegionId = (typeof REGION_IDS)[number];

/** Where the resistance comes from, relative to the torso. */
export const ANGLE_IDS = [
  'flat', 'incline', 'decline', 'vertical', 'horizontal',
  'overhead', 'high-to-low', 'low-to-high', 'neutral',
] as const;
export type AngleId = (typeof ANGLE_IDS)[number];

export const PATTERN_IDS = [
  'press', 'fly', 'pull', 'row', 'curl', 'extension', 'raise',
  'squat', 'hinge', 'lunge', 'shrug', 'carry', 'crunch', 'hold', 'jump', 'cardio',
] as const;
export type PatternId = (typeof PATTERN_IDS)[number];

export const POSTURE_IDS = [
  'standing', 'seated', 'lying', 'bent-over', 'kneeling', 'hanging', 'supported',
] as const;
export type PostureId = (typeof POSTURE_IDS)[number];

export const EQUIPMENT_IDS = [
  'barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'band', 'smith', 'other',
] as const;
export type EquipmentId = (typeof EQUIPMENT_IDS)[number];

/** Which side of the body the map draws a muscle on. */
export type BodyView = 'front' | 'back' | 'both';

export interface BilingualLabel {
  en: string;
  ar: string;
}

export interface RegionDefinition {
  id: RegionId;
  /** The one muscle this region belongs to. */
  muscle: MuscleId;
  labelKey: string;
  label: BilingualLabel;
  sortOrder: number;
}

export interface MuscleDefinition {
  id: MuscleId;
  labelKey: string;
  label: BilingualLabel;
  bodyView: BodyView;
  regions: RegionDefinition[];
  sortOrder: number;
}

/** [regionId, muscleId, English, Arabic] - the muscle is repeated so a region can
 *  never drift away from the muscle it belongs to. */
type RegionRow = [RegionId, MuscleId, string, string];

const REGION_ROWS: RegionRow[] = [
  ['chest-upper', 'chest', 'Upper chest', 'أعلى الصدر'],
  ['chest-mid', 'chest', 'Mid chest', 'منتصف الصدر'],
  ['chest-lower', 'chest', 'Lower chest', 'أسفل الصدر'],
  ['back-lats', 'back', 'Lats', 'اللاتس'],
  ['back-upper', 'back', 'Upper back (rhomboids, mid-traps)', 'أعلى الظهر (رومبويد ومنتصف الترابيس)'],
  ['back-lower', 'back', 'Lower back (erectors)', 'أسفل الظهر (العضلات الناصبة)'],
  ['delt-front', 'shoulders', 'Front delt', 'الكتف الأمامي'],
  ['delt-side', 'shoulders', 'Side delt', 'الكتف الجانبي'],
  ['delt-rear', 'shoulders', 'Rear delt', 'الكتف الخلفي'],
  ['biceps-long', 'biceps', 'Long head', 'الرأس الطويل'],
  ['biceps-short', 'biceps', 'Short head', 'الرأس القصير'],
  ['biceps-brachialis', 'biceps', 'Brachialis', 'العضلة العضدية'],
  ['triceps-long', 'triceps', 'Long head', 'الرأس الطويل'],
  ['triceps-lateral', 'triceps', 'Lateral head', 'الرأس الجانبي'],
  ['triceps-medial', 'triceps', 'Medial head', 'الرأس الإنسي'],
  ['forearm-flexors', 'forearms', 'Flexors (grip)', 'قابضات (القبضة)'],
  ['forearm-extensors', 'forearms', 'Extensors', 'باسطات'],
  ['core-rectus', 'core', 'Rectus abdominis', 'المستقيمة البطنية'],
  ['core-obliques', 'core', 'Obliques', 'المائلة'],
  ['core-deep', 'core', 'Deep core (transverse)', 'العضلات العميقة'],
  ['glute-max', 'glutes', 'Glute max', 'الألوية الكبرى'],
  ['glute-medius', 'glutes', 'Glute medius', 'الألوية الوسطى'],
  ['quad-rectus', 'quads', 'Rectus femoris', 'المستقيمة الفخذية'],
  ['quad-vastus-lateralis', 'quads', 'Vastus lateralis', 'الوحشية الجانبية'],
  ['quad-vastus-medialis', 'quads', 'Vastus medialis', 'الوحشية الإنسية'],
  ['ham-biceps-femoris', 'hamstrings', 'Biceps femoris', 'ذات الرأسين الفخذية'],
  ['ham-semitendinosus', 'hamstrings', 'Semitendinosus', 'نصف الوترية'],
  ['calf-gastrocnemius', 'calves', 'Gastrocnemius', 'التوأمية'],
  ['calf-soleus', 'calves', 'Soleus', 'النعلية'],
  ['trap-upper', 'traps', 'Upper traps', 'الترابيس العلوية'],
  ['trap-mid', 'traps', 'Mid traps', 'الترابيس الوسطى'],
  ['trap-lower', 'traps', 'Lower traps', 'الترابيس السفلية'],
  ['adductors', 'adductors', 'Adductors', 'المقربات'],
  ['neck', 'neck', 'Neck', 'الرقبة'],
];

/** [muscleId, English, Arabic, bodyView] in the order a member reads the body. */
type MuscleRow = [MuscleId, string, string, BodyView];

const MUSCLE_ROWS: MuscleRow[] = [
  ['chest', 'Chest', 'الصدر', 'front'],
  ['back', 'Back', 'الظهر', 'back'],
  ['shoulders', 'Shoulders', 'الكتف', 'both'],
  ['biceps', 'Biceps', 'البايسبس', 'front'],
  ['triceps', 'Triceps', 'الترايسبس', 'back'],
  ['forearms', 'Forearms', 'الساعد', 'both'],
  ['core', 'Core', 'البطن والجذع', 'front'],
  ['glutes', 'Glutes', 'المؤخرة', 'back'],
  ['quads', 'Quads', 'الفخذ الأمامي', 'front'],
  ['hamstrings', 'Hamstrings', 'الفخذ الخلفي', 'back'],
  ['calves', 'Calves', 'السمانة', 'back'],
  ['traps', 'Traps', 'الترابيس', 'back'],
  ['adductors', 'Adductors', 'المقربات', 'front'],
  ['neck', 'Neck', 'الرقبة', 'both'],
];

const ANGLE_LABELS: Record<AngleId, BilingualLabel> = {
  flat: { en: 'Flat', ar: 'مستوي' },
  incline: { en: 'Incline', ar: 'مائل لأعلى' },
  decline: { en: 'Decline', ar: 'مائل لأسفل' },
  vertical: { en: 'Vertical pull/press', ar: 'رأسي' },
  horizontal: { en: 'Horizontal', ar: 'أفقي' },
  overhead: { en: 'Overhead', ar: 'من فوق الرأس' },
  'high-to-low': { en: 'High to low', ar: 'من أعلى لأسفل' },
  'low-to-high': { en: 'Low to high', ar: 'من أسفل لأعلى' },
  neutral: { en: 'Neutral / no angle', ar: 'محايد' },
};

const PATTERN_LABELS: Record<PatternId, BilingualLabel> = {
  press: { en: 'Press', ar: 'دفع' },
  fly: { en: 'Fly', ar: 'فتح' },
  pull: { en: 'Pull', ar: 'سحب' },
  row: { en: 'Row', ar: 'تجديف' },
  curl: { en: 'Curl', ar: 'ثني' },
  extension: { en: 'Extension', ar: 'فرد' },
  raise: { en: 'Raise', ar: 'رفع' },
  squat: { en: 'Squat', ar: 'قرفصاء' },
  hinge: { en: 'Hinge', ar: 'ثني من الوسط' },
  lunge: { en: 'Lunge', ar: 'خطوة' },
  shrug: { en: 'Shrug', ar: 'رفع كتف' },
  carry: { en: 'Carry', ar: 'حمل' },
  crunch: { en: 'Crunch', ar: 'شد بطن' },
  hold: { en: 'Hold', ar: 'ثبات' },
  jump: { en: 'Jump', ar: 'قفز' },
  cardio: { en: 'Cardio', ar: 'كارديو' },
};

export const REGIONS: RegionDefinition[] = REGION_ROWS.map(([id, muscle, en, ar], index) => ({
  id,
  muscle,
  labelKey: `catalog.region.${id}`,
  label: { en, ar },
  sortOrder: (index + 1) * 10,
}));

export const REGION_BY_ID: Readonly<Record<RegionId, RegionDefinition>> =
  Object.freeze(REGIONS.reduce((acc, r) => { acc[r.id] = r; return acc; }, {} as Record<RegionId, RegionDefinition>));

export const MUSCLES: MuscleDefinition[] = MUSCLE_ROWS.map(([id, en, ar, bodyView], index) => ({
  id,
  labelKey: `catalog.muscle.${id}`,
  label: { en, ar },
  bodyView,
  sortOrder: (index + 1) * 10,
  regions: REGIONS.filter((r) => r.muscle === id).sort((a, b) => a.sortOrder - b.sortOrder),
}));

export const MUSCLE_BY_ID: Readonly<Record<MuscleId, MuscleDefinition>> =
  Object.freeze(MUSCLES.reduce((acc, m) => { acc[m.id] = m; return acc; }, {} as Record<MuscleId, MuscleDefinition>));

export const ANGLE_LABEL: Readonly<Record<AngleId, BilingualLabel>> = Object.freeze(ANGLE_LABELS);
export const PATTERN_LABEL: Readonly<Record<PatternId, BilingualLabel>> = Object.freeze(PATTERN_LABELS);

export const isMuscleId = (value: string): value is MuscleId => (MUSCLE_IDS as readonly string[]).includes(value);
export const isRegionId = (value: string): value is RegionId => (REGION_IDS as readonly string[]).includes(value);
export const isAngleId = (value: string): value is AngleId => (ANGLE_IDS as readonly string[]).includes(value);

/** The region a muscle falls back to when a set is attributed to the muscle but the
 *  exercise has no reviewed region yet. Never used to invent a region for a
 *  catalogue entry: entries are validated to name a real region of their muscle. */
export const muscleRegions = (muscle: MuscleId): RegionDefinition[] => MUSCLE_BY_ID[muscle].regions;
