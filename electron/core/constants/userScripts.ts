export const USER_SCRIPT_LIMITS = {
  maxScripts: 50,
  maxCodeBytes: 2 * 1024 * 1024,
  maxResponseBytes: 8 * 1024 * 1024,
  maxRequestBytes: 1024 * 1024,
  downloadTimeout: 60000,
  requestTimeout: 30000,
  maxConcurrentRequests: 16,
  maxTimeout: 120000,
  maxRedirects: 8,
} as const
