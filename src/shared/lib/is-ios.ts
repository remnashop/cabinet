export function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPadOS Safari reports itself as a Mac
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}
