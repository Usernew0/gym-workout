/**
 * The chat half of the bot: buttons answer, free text logs, anything else gets the menu.
 *
 * This sits in front of the command engine and decides only what the message *is*.
 * The answers themselves are built by the same functions the app and the existing
 * commands use, so a number in the chat is a number the app would show.
 */
import {
  buildTelegramCommandReply,
  buildEntitlementDenyReply,
  fetchFirestoreTelegramConfig,
  fetchFirestoreUserAccounts,
  fetchFirestoreWorkoutPlans,
  resolveTelegramAccess,
  escapeHtml,
  type FirestoreUserRecord,
  type FirestoreWorkoutPlanRecord,
} from './telegramBotEngine.js';
import { checkBotCommandEntitlement, isChatSurfaceOpen, resolveMemberEntitlements } from './entitlements.js';
import { buildMenuHint, buildReplyKeyboard, parseBotIntent, type BotIntent, type QuestionId } from './telegramIntents.js';
import { formatShortlist, matchPlanExercise, type ExerciseCandidate } from './telegramExerciseMatch.js';
import {
  buildLastExerciseReply,
  buildLatestWeightReply,
  buildMonthReply,
  computeMonthSummary,
  findLastExerciseLog,
} from './telegramAnswers.js';
import {
  LOG_DAILY_LIMIT,
  planSetWrite,
  planWaterWrite,
  planWeightWrite,
  reserveLogWrite,
  writeAccountPatch,
  writePlanPatch,
} from './telegramLogging.js';

export interface ChatContext {
  chatId: string;
  tgUsername: string;
  firstName: string;
  text: string;
  lang?: 'ar' | 'en';
}

export interface ChatResult {
  handled: boolean;
  reply?: string;
  /** What the message was, for the log line the server already writes. */
  intent?: string;
}

const meterKeyFor = (id: QuestionId): string =>
  id === 'today' ? 'workout' : id === 'week' || id === 'remaining' ? 'progress' : 'progress';

function memberLabel(account: FirestoreUserRecord | null): string {
  return escapeHtml(account?.displayName?.trim() || account?.username || '');
}

/** The one gate every answered question passes, exactly like the old commands. */
async function gateQuestion(
  account: FirestoreUserRecord | null,
  id: QuestionId
): Promise<string | null> {
  const decision = await checkBotCommandEntitlement(account?.username, meterKeyFor(id));
  if (decision.gate.allowed) return null;
  return buildEntitlementDenyReply(decision.gate, decision.entitlements, memberLabel(account));
}

function candidateLine(candidates: ExerciseCandidate[]): string {
  return candidates.map((c, i) => `${i + 1}. <b>${escapeHtml(c.name)}</b>`).join('\n');
}

export async function routeChatMessage(ctx: ChatContext): Promise<ChatResult> {
  const lang = ctx.lang || 'ar';
  const intent: BotIntent = parseBotIntent(ctx.text);

  if (intent.kind === 'command') {
    // The old commands are untouched: same builder, same gate, same text.
    return { handled: false, intent: `command:${intent.command}` };
  }

  const [tgConfig, accounts] = await Promise.all([
    fetchFirestoreTelegramConfig().catch(() => null),
    fetchFirestoreUserAccounts().catch(() => []),
  ]);
  const access = resolveTelegramAccess(accounts, tgConfig, ctx.chatId, ctx.tgUsername);
  // Read after the gate, for the member the gate identified: one member's plans, not the
  // whole collection on every message.
  const allPlans = access.authorized
    ? await fetchFirestoreWorkoutPlans(access.linkedAccount?.username).catch(() => [])
    : [];
  if (!access.authorized) {
    // The whitelist gate belongs to the command engine, which already words it.
    return { handled: false, intent: intent.kind };
  }
  const account = access.linkedAccount || null;

  // Free text and buttons are the package's chat surface. A package that has not opened
  // it gets the old path untouched: the command engine's own fallback answers the text,
  // which is what every member has today.
  if (!(await isChatSurfaceOpen(account?.username))) {
    return { handled: false, intent: `chat:closed:${intent.kind}` };
  }

  const plans: FirestoreWorkoutPlanRecord[] = account
    ? allPlans.filter(
        (p) => (p.ownerUsername || '').trim().toLowerCase() === account.username.trim().toLowerCase()
      )
    : [];

  if (intent.kind === 'menu') {
    return { handled: true, reply: buildMenuHint(lang), intent: `menu:${intent.reason}` };
  }

  if (intent.kind === 'question') {
    const denied = await gateQuestion(account, intent.id);
    if (denied) return { handled: true, reply: denied, intent: `question:${intent.id}` };

    if (intent.id === 'today' || intent.id === 'week' || intent.id === 'remaining') {
      // Reuse the shipped answers verbatim, so the chat cannot drift from the app.
      const reply = await buildTelegramCommandReply({
        chatId: ctx.chatId,
        tgUsername: ctx.tgUsername,
        firstName: ctx.firstName,
        text: intent.id === 'today' ? '/workout' : '/progress',
      });
      return { handled: true, reply, intent: `question:${intent.id}` };
    }

    if (intent.id === 'weight') {
      return { handled: true, reply: buildLatestWeightReply(account, lang), intent: 'question:weight' };
    }

    if (intent.id === 'month') {
      return { handled: true, reply: buildMonthReply(computeMonthSummary(plans), lang), intent: 'question:month' };
    }

    // lastExercise: resolve the name inside his own plan, never outside it.
    if (!plans.length) {
      return {
        handled: true,
        reply:
          lang === 'ar'
            ? 'مفيش خطة على حسابك لسه، فمفيش تمرين أسأل عنه.'
            : 'No plan on your account yet, so there is no exercise to look up.',
        intent: 'question:lastExercise',
      };
    }
    const plan = plans[0];
    if (!intent.exercise) {
      return {
        handled: true,
        reply:
          lang === 'ar'
            ? 'اكتب اسم التمرين بعد «آخر مرة»، مثال: <code>آخر مرة بنش</code>\n\nتمارينك:\n' +
              candidateLine(plan.exercises.map((e, i) => ({ id: String(e.id || i), name: String(e.name || '') })))
            : 'Type the exercise after “last”: <code>last bench</code>\n\nYour exercises:\n' +
              candidateLine(plan.exercises.map((e, i) => ({ id: String(e.id || i), name: String(e.name || '') }))),
        intent: 'question:lastExercise',
      };
    }
    const match = matchPlanExercise(plan, intent.exercise);
    if (match.status === 'none') {
      return {
        handled: true,
        reply:
          (lang === 'ar' ? 'مفيش تمرين بالاسم ده في خطتك. تمارينك:\n\n' : 'No exercise by that name in your plan. Your exercises:\n\n') +
          candidateLine(plan.exercises.map((e, i) => ({ id: String(e.id || i), name: String(e.name || '') }))),
        intent: 'question:lastExercise',
      };
    }
    if (match.status === 'many') {
      return { handled: true, reply: formatShortlist(match.matches, lang), intent: 'question:lastExercise' };
    }
    const only = match.matches[0];
    return {
      handled: true,
      reply: buildLastExerciseReply(only, findLastExerciseLog(plans, only), lang),
      intent: 'question:lastExercise',
    };
  }

  // ---- logging: free text, validated here, replied to only after the write lands ----
  if (!account) {
    return {
      handled: true,
      reply: lang === 'ar' ? 'حسابك مش مربوط بالبوت لسه.' : 'Your account is not linked to the bot yet.',
      intent: intent.kind,
    };
  }

  // Logging rides the same bot switch as the answers: a package with the bot closed
  // does not get writes either, or the switch would only hide the buttons.
  const entitlements = await resolveMemberEntitlements(account.username);
  if (!entitlements.bot.enabled) {
    return {
      handled: true,
      reply: lang === 'ar' ? 'البوت مقفول على باقتك.' : 'The bot is closed on your package.',
      intent: intent.kind,
    };
  }

  const budget = await reserveLogWrite(account.username, { limit: entitlements.bot.logWritesPerDay });
  if (!budget.granted) {
    return {
      handled: true,
      reply:
        lang === 'ar'
          ? `وصلت حد التسجيل النهاردة (${budget.limit}). كمّل من التطبيق.`
          : `You reached today's logging limit (${budget.limit}). Continue in the app.`,
      intent: intent.kind,
    };
  }

  if (intent.kind === 'logSet') {
    const plan = plans[0];
    if (!plan) {
      return {
        handled: true,
        reply: lang === 'ar' ? 'مفيش خطة على حسابك، فمش عارف أسجل على أنهي تمرين.' : 'No plan on your account to log against.',
        intent: 'logSet',
      };
    }
    const match = matchPlanExercise(plan, intent.exercise);
    if (match.status === 'none') {
      return {
        handled: true,
        reply:
          (lang === 'ar' ? 'مفيش تمرين بالاسم ده في خطتك. تمارينك:\n\n' : 'No exercise by that name in your plan. Your exercises:\n\n') +
          candidateLine(plan.exercises.map((e, i) => ({ id: String(e.id || i), name: String(e.name || '') }))),
        intent: 'logSet',
      };
    }
    if (match.status === 'many') {
      return { handled: true, reply: formatShortlist(match.matches, lang), intent: 'logSet' };
    }
    const write = planSetWrite(plan, {
      exercise: match.matches[0],
      weight: intent.weight,
      reps: intent.reps,
      unit: intent.unit,
    });
    if (!write.ok) {
      const why =
        write.reason === 'bad_weight'
          ? lang === 'ar' ? 'الوزن مش منطقي.' : 'That weight does not look right.'
          : write.reason === 'bad_reps'
            ? lang === 'ar' ? 'التكرارات مش منطقية.' : 'Those reps do not look right.'
            : lang === 'ar' ? 'مش لاقي الأسبوع اللي أسجل فيه.' : 'No week to log into.';
      return { handled: true, reply: why, intent: 'logSet' };
    }
    const written = await writePlanPatch(plan.id, write.patch);
    if (!written) {
      return {
        handled: true,
        reply: lang === 'ar' ? 'متحفظتش. جرب تاني.' : 'Not saved. Try again.',
        intent: 'logSet',
      };
    }
    return {
      handled: true,
      reply:
        lang === 'ar'
          ? `✅ <b>${escapeHtml(match.matches[0].name)}</b> — المجموعة ${write.setNumber}: ${intent.weight} × ${intent.reps}`
          : `✅ <b>${escapeHtml(match.matches[0].name)}</b> — set ${write.setNumber}: ${intent.weight} × ${intent.reps}`,
      intent: 'logSet',
    };
  }

  if (intent.kind === 'logWater') {
    const write = planWaterWrite(account, { glasses: intent.glasses, liters: intent.liters });
    if (!write.ok) {
      return { handled: true, reply: lang === 'ar' ? 'مش فاهم كمية المية.' : 'I could not read that amount of water.', intent: 'logWater' };
    }
    const written = await writeAccountPatch(account.id, write.patch);
    if (!written) {
      return { handled: true, reply: lang === 'ar' ? 'متحفظتش. جرب تاني.' : 'Not saved. Try again.', intent: 'logWater' };
    }
    return {
      handled: true,
      reply:
        lang === 'ar'
          ? `💧 المية النهاردة: <b>${write.glasses}</b> كوب`
          : `💧 Water today: <b>${write.glasses}</b> glasses`,
      intent: 'logWater',
    };
  }

  // logWeight
  const write = planWeightWrite(account, { value: intent.value, unit: intent.unit });
  if (!write.ok) {
    return { handled: true, reply: lang === 'ar' ? 'الوزن مش منطقي.' : 'That weight does not look right.', intent: 'logWeight' };
  }
  const written = await writeAccountPatch(account.id, write.patch);
  if (!written) {
    return { handled: true, reply: lang === 'ar' ? 'متحفظتش. جرب تاني.' : 'Not saved. Try again.', intent: 'logWeight' };
  }
  return {
    handled: true,
    reply:
      lang === 'ar'
        ? `⚖️ اتسجل وزن النهاردة: <b>${write.weight} ${write.unit}</b>`
        : `⚖️ Today's weight saved: <b>${write.weight} ${write.unit}</b>`,
    intent: 'logWeight',
  };
}

export { buildReplyKeyboard };
