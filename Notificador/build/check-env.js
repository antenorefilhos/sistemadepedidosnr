// O .env vai DENTRO do instalador (o PDV nao configura nada). Sem ele, ou com
// ele incompleto, o electron-builder geraria um instalador que nao funciona.
const fs = require('fs')
const path = require('path')

const arquivo = path.join(__dirname, '..', '.env')
const texto = fs.existsSync(arquivo) ? fs.readFileSync(arquivo, 'utf8') : ''
const obrigatorias = [
  'NOTIFIER_API_URL', 'NOTIFIER_EMAIL', 'NOTIFIER_PASSWORD',
  'DORSAL_DB_HOST', 'DORSAL_DB_NAME', 'DORSAL_DB_USER', 'DORSAL_DB_PASSWORD',
]
const faltando = obrigatorias.filter((c) => !new RegExp(`^\\s*${c}\\s*=\\s*\\S`, 'm').test(texto))
if (faltando.length) {
  console.error(`[ERRO] .env sem: ${faltando.join(', ')}`)
  process.exit(1)
}
if (/^\s*NOTIFIER_API_URL\s*=.*localhost/m.test(texto)) {
  console.error('[ERRO] NOTIFIER_API_URL aponta para localhost')
  process.exit(1)
}
