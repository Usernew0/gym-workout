// @ts-nocheck
export function getTelegramConfig() { return { botToken: '', authorizedUsers: [] }; }
export async function saveTelegramConfig() { return undefined; }
export async function fetchTelegramChatIdsDetailed() { return []; }
export async function sendDirectTelegramMessage() { return { ok: true }; }
export async function sendTelegramAlert() { return { ok: true }; }
export async function sendTelegramDocumentFile() { return { ok: true }; }
export function formatSecurityAlertTelegramMessage() { return ''; }
export function formatWaterIntakeTelegramMessage() { return ''; }
export async function testTelegramConnection() { return { ok: true }; }
export async function runTelegramBotDiagnostics() { return { ok: true }; }
export async function setTelegramWebhook() { return { ok: true }; }
export async function getTelegramWebhookInfo() { return { ok: true }; }
export async function deleteTelegramWebhook() { return { ok: true }; }
export async function fetchTelegramChatIdsFromUpdates() { return []; }

/* Auto-added stubs so the preview bundle resolves every import. */
export const fetchCapturedTelegramSenders = (..._a: any[]) => undefined;
export const clearCapturedTelegramSenders = (..._a: any[]) => undefined;
export const autoResolveTelegramUsers = (..._a: any[]) => undefined;
export const testTelegramMultiBroadcast = (..._a: any[]) => undefined;
export const syncTelegramBotCommands = (..._a: any[]) => undefined;
export const extractTelegramUsernamesFromProfiles = (..._a: any[]) => undefined;
export const mergeProfileUsernamesIntoWhitelist = (..._a: any[]) => undefined;
export const confirmOrRegisterTelegramUser = (..._a: any[]) => undefined;
export const addAuthorizedTelegramUser = (..._a: any[]) => undefined;
export const removeAuthorizedTelegramUser = (..._a: any[]) => undefined;
export const toggleAuthorizedTelegramUserStatus = (..._a: any[]) => undefined;
export const TELEGRAM_COMMAND_DEFINITIONS = (..._a: any[]) => undefined;
