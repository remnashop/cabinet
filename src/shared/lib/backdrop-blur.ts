const FIRST_TRUSTED_CHROMIUM = 120;

// Some Android WebViews (seen on a Huawei older than Chromium 120) draw no backdrop blur; @supports can't be trusted
// to tell, so the version decides
export function hasUnreliableBackdropBlur(userAgent: string): boolean {
  if (!/android/i.test(userAgent)) return false;
  const chromium = /Chrome\/(\d+)/.exec(userAgent);
  return chromium !== null && Number(chromium[1]) < FIRST_TRUSTED_CHROMIUM;
}
