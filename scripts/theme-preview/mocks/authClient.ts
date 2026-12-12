// @ts-nocheck
export async function authFetch() { return new Response('{}', { status: 200 }); }
export async function apiChangePassword() { return { success: true }; }
export async function apiSession() { return { authenticated: true, username: 'instinct' }; }
export async function apiLogin() { return { success: true, username: 'instinct' }; }
export async function apiVerify2FA() { return { success: true }; }
export async function apiRequestPasswordReset() { return { success: true }; }
export function setAuthToken() {}
export function clearAuthToken() {}
export const LoginResponse = undefined;

/* Auto-added stubs so the preview bundle resolves every import. */
export const getAuthToken = (..._a: any[]) => undefined;
export async function apiTwoFactorSetup() { return { success: true }; }
export async function apiLogoutAll() { return { success: true }; }
