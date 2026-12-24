/**
 * Navegador embutido em outro app (Instagram, Facebook, WebView, nosso app
 * Capacitor). O Google recusa login ali, então o botão nem aparece: melhor do
 * que levar o cliente que veio do anúncio a uma tela de erro.
 */
export function isInAppBrowser(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  if (/FBAN|FBAV|FB_IAB|Instagram|Messenger|TikTok|musical_ly|BytedanceWebview|Line\//i.test(ua)) return true
  if (/Android/i.test(ua) && /; wv\)/i.test(ua)) return true
  // iPhone: todo navegador de verdade traz "Safari/"; WebView puro não.
  return /iPhone|iPad|iPod/i.test(ua) && !/Safari\//i.test(ua)
}
