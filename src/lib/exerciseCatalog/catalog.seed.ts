/**
 * Starter catalogue: a deliberately small, reviewed fixture.
 *
 * Every entry here maps to the muscle it is normally credited to in strength
 * training, with the region the movement loads most and the angle it is performed
 * at. The secondary muscles are the ones a coach would list as assisting; they are
 * attribution, not a measurement, and nothing in this file claims a movement
 * isolates a muscle.
 *
 * Two entries are left in `draft` on purpose: they are the proof that an unreviewed
 * entry stays off the map instead of colouring a body on a guess. The real catalogue
 * is expected to grow well past this fixture through the admin review flow.
 */
import { REGION_BY_ID } from './taxonomy.js';
import type { AngleId, EquipmentId, MuscleId, PatternId, RegionId } from './taxonomy.js';
import type { CatalogExercise, MuscleTarget, ReviewStatus } from './types.js';

const SEED_REVIEWER = 'seed';
const SEED_DATE = '2026-12-13';
const SEED_SOURCE = 'seed-v1';

/** A target names a region; the muscle comes from the vocabulary, never typed twice. */
const target = (region: RegionId): MuscleTarget => ({ muscle: REGION_BY_ID[region].muscle, region });

function ex(
  id: string,
  en: string,
  ar: string,
  aliases: string[],
  primaryRegion: RegionId,
  secondaryRegions: RegionId[],
  angle: AngleId,
  pattern: PatternId,
  equipment: EquipmentId,
  sortOrder: number,
  status: ReviewStatus = 'reviewed',
): CatalogExercise {
  return {
    id: `ex.${id}`,
    name: { en, ar },
    aliases,
    primary: target(primaryRegion),
    secondary: secondaryRegions.map(target),
    angle,
    pattern,
    equipment,
    sortOrder,
    review: {
      status,
      reviewedBy: status === 'reviewed' ? SEED_REVIEWER : undefined,
      reviewedAt: status === 'reviewed' ? SEED_DATE : undefined,
      source: status === 'reviewed' ? SEED_SOURCE : undefined,
    },
  };
}

export const SEED_CATALOG: CatalogExercise[] = [
  // Chest
  ex('barbell-bench-press', 'Barbell Bench Press', 'بنش برس بالبار', ['bench press', 'flat bench', 'bb bench'],
    'chest-mid', ['chest-lower', 'triceps-lateral', 'delt-front'], 'flat', 'press', 'barbell', 100),
  ex('incline-barbell-bench-press', 'Incline Barbell Bench Press', 'بنش برس مائل بالبار', ['incline bench', 'incline press'],
    'chest-upper', ['delt-front', 'triceps-lateral'], 'incline', 'press', 'barbell', 110),
  ex('incline-dumbbell-press', 'Incline Dumbbell Press', 'بنش برس مائل بالدمبل', ['incline db press', 'incline dumbbell bench'],
    'chest-upper', ['delt-front', 'triceps-long'], 'incline', 'press', 'dumbbell', 120),
  ex('decline-bench-press', 'Decline Bench Press', 'بنش برس منحدر بالبار', ['decline press'],
    'chest-lower', ['triceps-lateral', 'delt-front'], 'decline', 'press', 'barbell', 130),
  ex('cable-fly', 'Cable Fly', 'فتح بالكابل', ['cable crossover', 'cable flyes'],
    'chest-mid', ['delt-front'], 'horizontal', 'fly', 'cable', 140),
  ex('pec-deck', 'Pec Deck', 'بيك ديك', ['machine fly', 'butterfly machine'],
    'chest-mid', ['delt-front'], 'flat', 'fly', 'machine', 150),
  ex('push-up', 'Push-Up', 'بوش أب', ['press up', 'pushup'],
    'chest-mid', ['triceps-lateral', 'delt-front', 'core-rectus'], 'flat', 'press', 'bodyweight', 160),

  // Back
  ex('lat-pulldown', 'Lat Pulldown', 'سحب علوي', ['pulldown', 'wide grip pulldown'],
    'back-lats', ['biceps-long', 'back-upper'], 'vertical', 'pull', 'cable', 200),
  ex('pull-up', 'Pull-Up', 'عقلة', ['pullup', 'chin up', 'chinup'],
    'back-lats', ['biceps-short', 'back-upper'], 'vertical', 'pull', 'bodyweight', 210),
  ex('barbell-row', 'Barbell Row', 'تجديف بالبار', ['bent over row', 'bent-over barbell row', 'bb row'],
    'back-upper', ['back-lats', 'biceps-long', 'back-lower'], 'horizontal', 'row', 'barbell', 220),
  ex('seated-cable-row', 'Seated Cable Row', 'تجديف أرضي بالكابل', ['cable row', 'low row'],
    'back-upper', ['back-lats', 'biceps-long'], 'horizontal', 'row', 'cable', 230),
  ex('single-arm-dumbbell-row', 'Single-Arm Dumbbell Row', 'تجديف بدمبل بذراع واحدة', ['one arm row', 'db row'],
    'back-lats', ['back-upper', 'biceps-long'], 'horizontal', 'row', 'dumbbell', 240),
  ex('straight-arm-pulldown', 'Straight-Arm Pulldown', 'سحب بذراع مستقيمة', ['straight arm pull down'],
    'back-lats', ['triceps-long'], 'high-to-low', 'pull', 'cable', 250),
  ex('back-extension', 'Back Extension', 'تمديد أسفل الظهر', ['hyperextension', '45 degree back extension'],
    'back-lower', ['glute-max', 'ham-biceps-femoris'], 'neutral', 'hinge', 'bodyweight', 260),

  // Shoulders
  ex('overhead-press', 'Overhead Press', 'ضغط من فوق الرأس', ['military press', 'shoulder press', 'ohp'],
    'delt-front', ['triceps-lateral', 'delt-side', 'core-deep'], 'overhead', 'press', 'barbell', 300),
  ex('dumbbell-shoulder-press', 'Dumbbell Shoulder Press', 'ضغط كتف بالدمبل', ['db shoulder press', 'seated db press'],
    'delt-front', ['triceps-lateral', 'delt-side'], 'overhead', 'press', 'dumbbell', 310),
  ex('lateral-raise', 'Lateral Raise', 'رفرفة جانبية', ['side raise', 'db lateral raise', 'side lateral'],
    'delt-side', ['trap-upper'], 'neutral', 'raise', 'dumbbell', 320),
  ex('cable-lateral-raise', 'Cable Lateral Raise', 'رفرفة جانبية بالكابل', ['cable side raise'],
    'delt-side', ['trap-upper'], 'low-to-high', 'raise', 'cable', 330),
  ex('rear-delt-fly', 'Rear Delt Fly', 'رفرفة خلفية', ['reverse fly', 'rear delt raise', 'bent over fly'],
    'delt-rear', ['back-upper', 'trap-mid'], 'horizontal', 'fly', 'dumbbell', 340),
  ex('face-pull', 'Face Pull', 'فيس بول', ['facepull', 'rope face pull'],
    'delt-rear', ['trap-mid', 'back-upper'], 'high-to-low', 'pull', 'cable', 350),

  // Arms
  ex('barbell-curl', 'Barbell Curl', 'بايسبس بالبار', ['bb curl', 'standing barbell curl'],
    'biceps-short', ['biceps-long', 'forearm-flexors'], 'neutral', 'curl', 'barbell', 400),
  ex('incline-dumbbell-curl', 'Incline Dumbbell Curl', 'بايسبس مائل بالدمبل', ['incline db curl'],
    'biceps-long', ['biceps-short'], 'incline', 'curl', 'dumbbell', 410),
  ex('hammer-curl', 'Hammer Curl', 'هامر كيرل', ['hammer curls', 'neutral grip curl'],
    'biceps-brachialis', ['forearm-flexors', 'biceps-long'], 'neutral', 'curl', 'dumbbell', 420),
  ex('cable-triceps-pushdown', 'Cable Triceps Pushdown', 'ترايسبس بالكابل', ['pushdown', 'tricep pushdown', 'rope pushdown'],
    'triceps-lateral', ['triceps-medial'], 'high-to-low', 'extension', 'cable', 430),
  ex('overhead-triceps-extension', 'Overhead Triceps Extension', 'تمديد ترايسبس من فوق الرأس', ['french press', 'overhead extension'],
    'triceps-long', ['triceps-medial'], 'overhead', 'extension', 'dumbbell', 440),
  ex('skull-crusher', 'Skull Crusher', 'سكل كراشر', ['lying triceps extension', 'skullcrusher'],
    'triceps-long', ['triceps-lateral'], 'flat', 'extension', 'barbell', 450),

  // Legs
  ex('back-squat', 'Back Squat', 'سكوات خلفي', ['squat', 'barbell squat', 'bb squat'],
    'quad-rectus', ['glute-max', 'quad-vastus-lateralis', 'ham-biceps-femoris', 'core-deep'], 'neutral', 'squat', 'barbell', 500),
  ex('leg-press', 'Leg Press', 'دفع الأرجل', ['legpress', '45 degree leg press'],
    'quad-vastus-lateralis', ['glute-max', 'ham-biceps-femoris'], 'neutral', 'squat', 'machine', 510),
  ex('romanian-deadlift', 'Romanian Deadlift', 'رفعة رومانية', ['rdl', 'romanian dl', 'stiff leg deadlift'],
    'ham-biceps-femoris', ['glute-max', 'back-lower'], 'neutral', 'hinge', 'barbell', 520),
  ex('leg-curl', 'Leg Curl', 'ثني الرجل', ['hamstring curl', 'lying leg curl', 'seated leg curl'],
    'ham-semitendinosus', ['ham-biceps-femoris', 'calf-gastrocnemius'], 'neutral', 'curl', 'machine', 530),
  ex('leg-extension', 'Leg Extension', 'فرد الرجل', ['quad extension', 'knee extension'],
    'quad-vastus-medialis', ['quad-rectus'], 'neutral', 'extension', 'machine', 540),
  ex('hip-thrust', 'Hip Thrust', 'هيب ثراست', ['barbell hip thrust', 'glute bridge'],
    'glute-max', ['ham-biceps-femoris', 'quad-rectus'], 'neutral', 'hinge', 'barbell', 550),
  ex('bulgarian-split-squat', 'Bulgarian Split Squat', 'سكوات بلغاري', ['split squat', 'rear foot elevated split squat'],
    'quad-vastus-lateralis', ['glute-max', 'glute-medius', 'adductors'], 'neutral', 'lunge', 'dumbbell', 560),
  ex('standing-calf-raise', 'Standing Calf Raise', 'رفع السمانة واقف', ['calf raise', 'calf press'],
    'calf-gastrocnemius', ['calf-soleus'], 'neutral', 'raise', 'machine', 570),
  ex('seated-calf-raise', 'Seated Calf Raise', 'رفع السمانة قاعد', ['seated calf'],
    'calf-soleus', ['calf-gastrocnemius'], 'neutral', 'raise', 'machine', 580),

  // Core
  ex('cable-crunch', 'Cable Crunch', 'شد بطن بالكابل', ['kneeling cable crunch'],
    'core-rectus', ['core-obliques'], 'high-to-low', 'crunch', 'cable', 600),
  ex('hanging-leg-raise', 'Hanging Leg Raise', 'رفع الأرجل معلق', ['leg raise', 'hanging knee raise'],
    'core-rectus', ['core-deep', 'forearm-flexors'], 'neutral', 'hold', 'bodyweight', 610),
  ex('plank', 'Plank', 'بلانك', ['front plank', 'plank hold'],
    'core-deep', ['core-rectus', 'delt-front'], 'neutral', 'hold', 'bodyweight', 620),

  // Traps and grip
  ex('barbell-shrug', 'Barbell Shrug', 'رفع كتف بالبار', ['shrug', 'db shrug', 'dumbbell shrug'],
    'trap-upper', ['forearm-flexors'], 'vertical', 'shrug', 'barbell', 700),
  ex('farmer-carry', "Farmer's Carry", 'حمل المزارع', ['farmers walk', 'farmer walk'],
    'forearm-flexors', ['trap-upper', 'core-deep'], 'neutral', 'carry', 'dumbbell', 710),

  // Deliberately unreviewed: the map must ignore these until a coach signs them off.
  ex('machine-chest-press', 'Machine Chest Press', 'بنش برس جهاز', ['chest press machine'],
    'chest-mid', ['triceps-lateral', 'delt-front'], 'flat', 'press', 'machine', 170, 'draft'),
  ex('cable-pullover', 'Cable Pullover', 'سحب من فوق بالكابل', ['pullover'],
    'back-lats', ['triceps-long', 'chest-lower'], 'overhead', 'pull', 'cable', 270, 'draft'),
  // His sheet, stated by name: the thirteen entries whose fields the sheet itself states.
  // The draft's other twenty-one were inferred from the name, and they are not here.
  ex('dumbbell-romanian-deadlift', "Dumbbell Romanian Deadlift", "رفعة رومانية بالدمبل", ['Dumbbell RDL', 'DB RDL', 'رومانيان دمبل'],
    'ham-biceps-femoris', ['glute-max', 'back-lats'], 'neutral', 'hinge', 'dumbbell', 1003),
  ex('dumbbell-bench-press', "Dumbbell Bench Press", "بنش بالدمبل", ['Dumbbell Flat Press', 'Flat Dumbbell Press', 'DB Bench Press', 'بنش دمبل'],
    'chest-upper', ['triceps-long', 'delt-front'], 'flat', 'press', 'dumbbell', 1009),
  ex('smith-machine-incline-press', "Smith Machine Incline Press", "بنش سميث مائل", ['60° Smith Machine Chest Press', 'Smith Machine Chest Press', 'Smith Incline Press', 'سميث بنش'],
    'chest-upper', ['triceps-long', 'delt-front'], 'incline', 'press', 'smith', 1010),
  ex('seated-dumbbell-curl', "Seated Dumbbell Curl", "بايسبس دمبل جالس", ['Seated Curl', 'Dumbbell Curl', 'بايسبس جالس'],
    'biceps-long', [], 'neutral', 'curl', 'dumbbell', 1012),
  ex('dead-hang', "Dead Hang", "التعلق الميت", ['Dead Hang (Superset A)', 'Bar Hang', 'تعلق'],
    'forearm-flexors', ['back-lats'], 'vertical', 'hold', 'bodyweight', 1013),
  ex('deadlift', "Deadlift", "رفعة أرضية", ['Conventional Deadlift', 'ديدليفت'],
    'back-lats', ['ham-biceps-femoris', 'glute-max', 'trap-upper'], 'neutral', 'hinge', 'barbell', 1015),
  ex('sumo-deadlift', "Sumo Deadlift", "رفعة أرضية سومو", ['Sumo Deadlift'],
    'glute-max', ['ham-biceps-femoris', 'quad-rectus', 'back-lats'], 'neutral', 'hinge', 'barbell', 1016),
  ex('arnold-press', "Arnold Press", "أرنولد برس", ['Arnold Press'],
    'delt-front', ['triceps-long'], 'overhead', 'press', 'dumbbell', 1017),
  ex('concentration-curl', "Concentration Curl", "بايسبس تركيز", ['Concentration Curls'],
    'biceps-long', [], 'neutral', 'curl', 'dumbbell', 1018),
  ex('close-grip-bench-press', "Close-Grip Bench Press", "بنش قبضة ضيقة", ['CGBP', 'Close Grip Bench'],
    'triceps-long', ['chest-upper'], 'flat', 'press', 'barbell', 1019),
  ex('front-squat', "Front Squat", "سكوات أمامي", ['Front Squats'],
    'quad-rectus', ['glute-max', 'core-rectus'], 'vertical', 'squat', 'barbell', 1022),
  ex('side-plank', "Side Plank", "بلانك جانبي", ['Side Planks'],
    'core-rectus', [], 'neutral', 'hold', 'bodyweight', 1028),
  ex('incline-treadmill-walk', "Incline Treadmill Walk", "مشي مائل على السير", ['Incline Walk', 'Treadmill Walk'],
    'calf-gastrocnemius', ['quad-rectus', 'ham-biceps-femoris'], 'incline', 'cardio', 'machine', 1033),
];

/** Muscles the seed deliberately covers nothing for, so the map's "no data" state is
 *  reachable with the fixture. Kept explicit instead of implied by the data. */
export const SEED_UNCOVERED_MUSCLES: MuscleId[] = ['neck', 'adductors'];
