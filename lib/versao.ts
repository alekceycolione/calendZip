/**
 * Versão do app exibida no rodapé da interface.
 *
 * Fonte única de verdade: o valor é lido do `package.json` em tempo de
 * build, então não há como a versão exibida divergir da versionada.
 *
 * Quando bumpar a versão: altere `version` no `package.json` (único lugar
 * necessário) — o rodapé e o export JSON seguem automaticamente.
 */
export const APP_VERSION: string = (() => {
  try {
    // Import estatico do package.json (bundler resolve em build time).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pkg = require('../package.json') as { version?: string }
    return pkg.version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
})()

/** Versão exibida ao usuário, ex: "v1.1.0". */
export const APP_VERSION_LABEL = `v${APP_VERSION}`
