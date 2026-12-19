/** Build-time version info (vite define; falls back when running outside vite, e.g. tsx tests). */
export const APP_VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";
export const APP_COMMIT: string = typeof __APP_COMMIT__ === "string" ? __APP_COMMIT__ : "dev";
export const versionLabel = (): string => `v${APP_VERSION}${APP_COMMIT && APP_COMMIT !== "dev" ? ` (${APP_COMMIT})` : " (dev)"}`;
