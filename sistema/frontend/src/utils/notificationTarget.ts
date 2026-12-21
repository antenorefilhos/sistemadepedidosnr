/**
 * Destino do clique num aviso do sininho. O endereco vem do servidor: caminho
 * da propria loja ("/p/vinho-x-123") ou, vindo de banner, uma URL completa.
 * URL da propria loja vira caminho (navegacao sem recarregar); de outro site
 * abre por navegacao normal; esquema que nao seja http(s) e descartado.
 */
export function notificationTarget(
  url: string | null | undefined,
  origin: string,
): { href: string; external: boolean } | null {
  const raw = (url || '').trim()
  if (!raw) return null

  if (raw.startsWith('/') && !raw.startsWith('//')) return { href: raw, external: false }

  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (parsed.origin === origin) return { href: `${parsed.pathname}${parsed.search}${parsed.hash}`, external: false }
    return { href: parsed.href, external: true }
  } catch {
    return null
  }
}
