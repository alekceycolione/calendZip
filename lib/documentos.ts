import type { DocumentoPost } from '@/lib/supabase/database.types'

/**
 * MIME types dos documentos aceitos pelo app.
 *
 * Por que existe: o upload precisa informar o `contentType` explicitamente.
 * Sem isso o Supabase Storage guarda o objeto sem mime e serve o arquivo
 * como `text/plain` — o navegador então MOSTRA O CÓDIGO-FONTE em vez de
 * renderizar o HTML.
 *
 * Mantido em um único lugar para que o upload (components/calendario-cliente.tsx)
 * e o restore do backup (lib/backup-completo.ts) usem o mesmo mapa.
 */
export const MIME_DOCUMENTO: Record<DocumentoPost['tipo'], string> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  html: 'text/html',
}

export const TIPOS_DOCUMENTO = ['png', 'svg', 'mp4', 'html'] as const
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number]

/** Detecta o tipo do documento pela extensão do nome do arquivo. */
export function detectarTipoDocumento(nome: string): TipoDocumento | null {
  const ext = nome.split('.').pop()?.toLowerCase() ?? ''
  return (TIPOS_DOCUMENTO as readonly string[]).includes(ext)
    ? (ext as TipoDocumento)
    : null
}

/** MIME type correspondente ao documento (null se o tipo for desconhecido). */
export function mimeDoDocumento(tipo: string): string | null {
  return MIME_DOCUMENTO[tipo as DocumentoPost['tipo']] ?? null
}
