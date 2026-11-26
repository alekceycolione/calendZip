import { Document, Image, Page, Text, View, StyleSheet } from '@react-pdf/renderer'
import { formatarDataPtBr, formatarDataHoraPtBr } from '@/lib/utils-backup'
import type { ImagemProcessada } from '@/lib/image-processor'
import type { DocumentoPost } from '@/lib/supabase/database.types'

type Entrada = {
  id: string
  numero: number
  data_post: string
  hora_prevista: string
  horario_sugerido?: string | null
  plataforma: string | null
  pilar: string | null
  tema: string | null
  objetivo: string | null
  formato: string | null
  gancho: string | null
  legenda: string | null
  briefing?: string | null
  cta: string | null
  compliance: string | null
  hashtags?: string | null
  status: string
  imagens: string[] | null
  imagensProcessadas?: ImagemProcessada[]
  documentos?: DocumentoPost[]
  nota?: number | null
  modificacoes?: string | null
  created_at: string
  updated_at: string
}

type Alteracao = {
  id: string
  entrada_id: string
  diff: Record<string, { de: unknown; para: unknown }>
  criado_em: string
  usuarios: { nome: string; email: string } | null
}

export type BackupDocumentProps = {
  clienteNome: string
  calendarioTitulo: string
  periodoInicio: string
  periodoFim: string
  geradoEm: string
  geradoPor: string
  totalAnexos: number
  entradas: Entrada[]
  alteracoes: Alteracao[]
}

const IMG_WIDTH = 280
const IMG_HEIGHT = 210

// Paleta inspirada no design system (calendZip Dashboard)
const C = {
  primary: '#0891B2',
  primaryDark: '#164E63',
  primaryLight: '#22D3EE',
  accent: '#059669',
  text: '#0F172A',
  textMuted: '#475569',
  textSubtle: '#94A3B8',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  bg: '#FFFFFF',
  bgMuted: '#F8FAFC',
  bgAccent: '#ECFEFF',
  bgWarning: '#FEF3C7',
  warningBorder: '#F59E0B',
  warningText: '#92400E',
}

const styles = StyleSheet.create({
  // Page base
  page: {
    paddingTop: 48,
    paddingBottom: 56,
    paddingHorizontal: 48,
    fontSize: 10,
    color: C.text,
    fontFamily: 'Helvetica',
    lineHeight: 1.5,
  },

  // Accent bar (top of cover)
  accentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 6,
    backgroundColor: C.primary,
  },

  // Brand
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 32,
  },
  brandDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: C.primary,
  },
  brandText: {
    fontSize: 9,
    fontWeight: 700,
    letterSpacing: 1.5,
    color: C.primary,
    textTransform: 'uppercase',
  },

  // Cover typography
  coverTitle: {
    fontSize: 32,
    fontWeight: 700,
    color: C.text,
    marginBottom: 12,
    lineHeight: 1.15,
  },
  coverSubtitle: {
    fontSize: 13,
    color: C.textMuted,
    marginBottom: 40,
    lineHeight: 1.5,
  },

  // Meta block
  metaBlock: {
    marginBottom: 32,
  },
  metaRow: {
    flexDirection: 'row',
    paddingVertical: 7,
    borderBottomWidth: 0.5,
    borderBottomColor: C.border,
  },
  metaLabel: {
    width: 100,
    fontSize: 9,
    color: C.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  metaValue: {
    flex: 1,
    fontSize: 11,
    color: C.text,
    fontWeight: 500,
  },

  // Stats box
  statsBox: {
    backgroundColor: C.bgAccent,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#A5F3FC',
    padding: 20,
    marginBottom: 32,
  },
  statsTitle: {
    fontSize: 8,
    fontWeight: 700,
    color: C.primaryDark,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 14,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
  },
  statItem: {
    flex: 1,
    paddingRight: 12,
    borderRightWidth: 0.5,
    borderRightColor: '#A5F3FC',
  },
  statItemLast: {
    borderRightWidth: 0,
  },
  statValue: {
    fontSize: 24,
    fontWeight: 700,
    color: C.primaryDark,
    marginBottom: 2,
  },
  statLabel: {
    fontSize: 8,
    color: C.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },

  // Warning box
  warningBox: {
    backgroundColor: C.bgWarning,
    borderLeftWidth: 3,
    borderLeftColor: C.warningBorder,
    borderRadius: 4,
    padding: 14,
  },
  warningTitle: {
    fontSize: 9,
    fontWeight: 700,
    color: C.warningText,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  warningText: {
    fontSize: 9.5,
    color: C.warningText,
    lineHeight: 1.6,
  },

  // Section title (used on sumário + detalhe)
  sectionTitle: {
    fontSize: 16,
    fontWeight: 700,
    color: C.text,
    marginBottom: 4,
  },
  sectionSubtitle: {
    fontSize: 10,
    color: C.textMuted,
    marginBottom: 20,
  },
  sectionDivider: {
    height: 1,
    backgroundColor: C.border,
    marginBottom: 20,
  },

  // Table (sumário)
  table: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 4,
    overflow: 'hidden',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: C.bgMuted,
    borderBottomWidth: 1,
    borderBottomColor: C.borderStrong,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
  tableHeaderText: {
    fontSize: 8,
    fontWeight: 700,
    color: C.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.5,
    borderBottomColor: C.border,
    paddingVertical: 9,
    paddingHorizontal: 10,
  },
  tableRowLast: {
    borderBottomWidth: 0,
  },
  tableCell: {
    fontSize: 9.5,
    color: C.text,
  },
  tableCellMuted: {
    fontSize: 9.5,
    color: C.textMuted,
  },
  thNumero: { width: 32 },
  thData: { width: 70 },
  thPlataforma: { width: 75 },
  thPilar: { width: 95 },
  thTema: { flex: 1, paddingRight: 8 },
  thStatus: { width: 80, textAlign: 'right' },

  // Post detail page
  postHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingBottom: 16,
    marginBottom: 24,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  postNumero: {
    fontSize: 22,
    fontWeight: 700,
    color: C.primary,
    width: 40,
  },
  postHeaderText: {
    flex: 1,
  },
  postLabel: {
    fontSize: 8,
    fontWeight: 700,
    color: C.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  postTema: {
    fontSize: 15,
    fontWeight: 700,
    color: C.text,
    lineHeight: 1.3,
  },

  // Field rows (compact, for post detail)
  fieldRow: {
    flexDirection: 'row',
    paddingVertical: 5,
  },
  fieldLabel: {
    width: 80,
    fontSize: 9,
    color: C.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  fieldValue: {
    flex: 1,
    fontSize: 10,
    color: C.text,
  },

  // Field blocks (textareas)
  fieldBlock: {
    marginBottom: 14,
  },
  fieldBlockLabel: {
    fontSize: 8,
    fontWeight: 700,
    color: C.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  fieldBlockBox: {
    backgroundColor: C.bgMuted,
    padding: 10,
    borderRadius: 4,
    borderWidth: 0.5,
    borderColor: C.border,
  },
  fieldBlockValue: {
    fontSize: 10,
    color: C.text,
    lineHeight: 1.5,
  },

  // Image grid
  imagemGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  imagem: {
    width: IMG_WIDTH,
    height: IMG_HEIGHT,
    borderRadius: 4,
    borderWidth: 0.5,
    borderColor: C.border,
  },
  imagemFalha: {
    width: IMG_WIDTH,
    height: 40,
    backgroundColor: C.bgMuted,
    borderWidth: 0.5,
    borderColor: C.border,
    borderRadius: 4,
    padding: 10,
    fontSize: 8,
    color: C.textMuted,
    justifyContent: 'center',
  },

  // History
  histTitle: {
    fontSize: 11,
    fontWeight: 700,
    color: C.text,
    marginTop: 18,
    marginBottom: 10,
  },
  histItem: {
    flexDirection: 'row',
    paddingVertical: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: C.border,
  },
  histData: { width: 110, fontSize: 8.5, color: C.textMuted },
  histUsuario: { width: 100, fontSize: 8.5, color: C.text },
  histCampos: { flex: 1, fontSize: 8.5, color: C.text },

  // Footer
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 48,
    right: 48,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 0.5,
    borderTopColor: C.border,
  },
  footerText: {
    fontSize: 7.5,
    color: C.textSubtle,
    letterSpacing: 0.3,
  },
  footerPage: {
    fontSize: 7.5,
    color: C.textSubtle,
  },
})

function Footer({ texto }: { texto: string }) {
  return (
    <View style={styles.footer} fixed>
      <Text style={styles.footerText}>{texto}</Text>
      <Text
        style={styles.footerPage}
        render={({ pageNumber, totalPages }) =>
          `${String(pageNumber).padStart(2, '0')} / ${String(totalPages).padStart(2, '0')}`
        }
      />
    </View>
  )
}

function statusLabel(status: string): string {
  return { planejado: 'Planejado', alterado: 'Alterado', aprovado: 'Aprovado', publicado: 'Publicado' }[status] || status
}

function statusColor(status: string): string {
  return {
    planejado: '#0891B2',
    alterado: '#D97706',
    aprovado: '#0284C7',
    publicado: '#059669',
  }[status] || C.textMuted
}

function camposAlterados(diff: Record<string, { de: unknown; para: unknown }>): string {
  return Object.keys(diff).join(', ') || '-'
}

export function BackupDocument(props: BackupDocumentProps) {
  const {
    clienteNome,
    calendarioTitulo,
    periodoInicio,
    periodoFim,
    geradoEm,
    geradoPor,
    totalAnexos,
    entradas,
    alteracoes,
  } = props

  const alteracoesPorEntrada = new Map<string, Alteracao[]>()
  for (const a of alteracoes) {
    const lista = alteracoesPorEntrada.get(a.entrada_id) ?? []
    lista.push(a)
    alteracoesPorEntrada.set(a.entrada_id, lista)
  }

  const totalImagens = entradas.reduce(
    (acc, e) => acc + (e.imagensProcessadas?.length || 0),
    0
  )

  const footerTexto = `calendZip · Backup · ${clienteNome} · ${formatarDataPtBr(periodoInicio)} → ${formatarDataPtBr(periodoFim)}`

  return (
    <Document
      title={`Backup ${clienteNome} ${periodoInicio}_${periodoFim}`}
      author="calendZip"
      subject={`Backup de ${clienteNome} no período ${periodoInicio} a ${periodoFim}`}
    >
      {/* =================== PÁGINA 1: CAPA =================== */}
      <Page size="A4" style={styles.page}>
        <View style={styles.accentBar} fixed />

        {/* Brand */}
        <View style={styles.brand}>
          <View style={styles.brandDot} />
          <Text style={styles.brandText}>calendZip · Backup</Text>
        </View>

        {/* Title block */}
        <Text style={styles.coverTitle}>Backup de Conteúdo</Text>
        <Text style={styles.coverSubtitle}>
          Arquivo de auditoria pesquisável — snapshot do calendário no momento da geração.
        </Text>

        {/* Metadata */}
        <View style={styles.metaBlock}>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Cliente</Text>
            <Text style={styles.metaValue}>{clienteNome}</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Calendário</Text>
            <Text style={styles.metaValue}>{calendarioTitulo}</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Período</Text>
            <Text style={styles.metaValue}>
              {formatarDataPtBr(periodoInicio)} até {formatarDataPtBr(periodoFim)}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Gerado em</Text>
            <Text style={styles.metaValue}>{formatarDataHoraPtBr(geradoEm)}</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Gerado por</Text>
            <Text style={styles.metaValue}>{geradoPor}</Text>
          </View>
        </View>

        {/* Stats box */}
        <View style={styles.statsBox}>
          <Text style={styles.statsTitle}>Resumo</Text>
          <View style={styles.statsRow}>
            <View style={styles.statItem}>
              <Text style={styles.statValue}>{entradas.length}</Text>
              <Text style={styles.statLabel}>Postagens</Text>
            </View>
            <View style={styles.statItem}>
              <Text style={styles.statValue}>{alteracoes.length}</Text>
              <Text style={styles.statLabel}>Alterações</Text>
            </View>
            <View style={[styles.statItem, styles.statItemLast]}>
              <Text style={styles.statValue}>{totalImagens}</Text>
              <Text style={styles.statLabel}>Imagens</Text>
            </View>
          </View>
        </View>

        {/* Warning */}
        <View style={styles.warningBox}>
          <Text style={styles.warningTitle}>Aviso</Text>
          <Text style={styles.warningText}>
            Os dados originais foram removidos do banco de dados principal após a geração deste PDF.
            As {totalImagens > 0 ? `${totalImagens} ` : ''}imagens deste documento estão embutidas
            em qualidade reduzida (4:3, JPEG){totalAnexos > 0 ? ' e os arquivos originais em tamanho e qualidade preservados estão anexados a este PDF — abra o painel de anexos do seu leitor para extraí-los' : ''}.
            Use Ctrl/Cmd+F para pesquisar no texto.
          </Text>
        </View>

        <Footer texto={footerTexto} />
      </Page>

      {/* =================== PÁGINA 2: SUMÁRIO =================== */}
      <Page size="A4" style={styles.page}>
        <Text style={styles.sectionTitle}>Sumário</Text>
        <Text style={styles.sectionSubtitle}>
          {entradas.length} {entradas.length === 1 ? 'postagem' : 'postagens'} no período · ordenado por número
        </Text>
        <View style={styles.sectionDivider} />

        {entradas.length > 0 ? (
          <View style={styles.table}>
            <View style={styles.tableHeader}>
              <Text style={[styles.tableHeaderText, styles.thNumero]}>#</Text>
              <Text style={[styles.tableHeaderText, styles.thData]}>Data</Text>
              <Text style={[styles.tableHeaderText, styles.thPlataforma]}>Plataforma</Text>
              <Text style={[styles.tableHeaderText, styles.thPilar]}>Pilar</Text>
              <Text style={[styles.tableHeaderText, styles.thTema]}>Tema</Text>
              <Text style={[styles.tableHeaderText, styles.thStatus]}>Status</Text>
            </View>
            {entradas.map((e, idx) => (
              <View
                key={e.id}
                style={
                  idx === entradas.length - 1
                    ? [styles.tableRow, styles.tableRowLast]
                    : styles.tableRow
                }
                wrap={false}
              >
                <Text style={[styles.tableCell, styles.thNumero, { fontWeight: 700, color: C.primary }]}>
                  {e.numero}
                </Text>
                <Text style={[styles.tableCell, styles.thData]}>{formatarDataPtBr(e.data_post)}</Text>
                <Text style={[styles.tableCell, styles.thPlataforma]}>
                  {e.plataforma || '—'}
                </Text>
                <Text style={[styles.tableCell, styles.thPilar]}>{e.pilar || '—'}</Text>
                <Text style={[styles.tableCell, styles.thTema]}>{e.tema || '—'}</Text>
                <Text
                  style={[
                    styles.tableCell,
                    styles.thStatus,
                    { textAlign: 'right', color: statusColor(e.status), fontWeight: 700 },
                  ]}
                >
                  {statusLabel(e.status)}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={{ textAlign: 'center', color: C.textMuted, marginTop: 32, fontSize: 10 }}>
            Nenhuma postagem no período selecionado.
          </Text>
        )}

        <Footer texto={footerTexto} />
      </Page>

      {/* =================== PÁGINAS 3+: DETALHE POR POSTAGEM =================== */}
      {entradas.map((e) => {
        const hist = alteracoesPorEntrada.get(e.id) || []
        return (
          <Page key={e.id} size="A4" style={styles.page} wrap>
            <View style={styles.postHeader}>
              <Text style={styles.postNumero}>#{e.numero}</Text>
              <View style={styles.postHeaderText}>
                <Text style={styles.postLabel}>Postagem</Text>
                <Text style={styles.postTema}>{e.tema || '(Sem tema)'}</Text>
              </View>
            </View>

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Data</Text>
              <Text style={styles.fieldValue}>
                {formatarDataPtBr(e.data_post)}
                {e.hora_prevista ? ` · ${e.hora_prevista.slice(0, 5)}` : ''}
                {e.horario_sugerido ? ` (sugerido: ${e.horario_sugerido.slice(0, 5)})` : ''}
              </Text>
            </View>
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Plataforma</Text>
              <Text style={styles.fieldValue}>{e.plataforma || '—'}</Text>
            </View>
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Pilar</Text>
              <Text style={styles.fieldValue}>{e.pilar || '—'}</Text>
            </View>
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Status</Text>
              <Text style={[styles.fieldValue, { color: statusColor(e.status), fontWeight: 700 }]}>
                {statusLabel(e.status)}
              </Text>
            </View>
            {e.nota ? (
              <View style={styles.fieldRow}>
                <Text style={styles.fieldLabel}>Nota</Text>
                <Text style={styles.fieldValue}>{e.nota} de 5</Text>
              </View>
            ) : null}
            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>Formato</Text>
              <Text style={styles.fieldValue}>{e.formato || '—'}</Text>
            </View>

            <View style={{ marginTop: 14 }}>
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldBlockLabel}>Objetivo</Text>
                <View style={styles.fieldBlockBox}>
                  <Text style={styles.fieldBlockValue}>{e.objetivo || '—'}</Text>
                </View>
              </View>

              <View style={styles.fieldBlock}>
                <Text style={styles.fieldBlockLabel}>Gancho</Text>
                <View style={styles.fieldBlockBox}>
                  <Text style={styles.fieldBlockValue}>{e.gancho || '—'}</Text>
                </View>
              </View>

              <View style={styles.fieldBlock}>
                <Text style={styles.fieldBlockLabel}>Legenda completa</Text>
                <View style={styles.fieldBlockBox}>
                  <Text style={styles.fieldBlockValue}>{e.legenda || '—'}</Text>
                </View>
              </View>

              {e.briefing && (
                <View style={styles.fieldBlock}>
                  <Text style={styles.fieldBlockLabel}>Briefing</Text>
                  <View style={styles.fieldBlockBox}>
                    <Text style={styles.fieldBlockValue}>{e.briefing}</Text>
                  </View>
                </View>
              )}

              <View style={styles.fieldBlock}>
                <Text style={styles.fieldBlockLabel}>CTA</Text>
                <View style={styles.fieldBlockBox}>
                  <Text style={styles.fieldBlockValue}>{e.cta || '—'}</Text>
                </View>
              </View>

              {e.compliance && (
                <View style={styles.fieldBlock}>
                  <Text style={styles.fieldBlockLabel}>Compliance</Text>
                  <View style={styles.fieldBlockBox}>
                    <Text style={styles.fieldBlockValue}>{e.compliance}</Text>
                  </View>
                </View>
              )}

              {e.hashtags && (
                <View style={styles.fieldBlock}>
                  <Text style={styles.fieldBlockLabel}>Hashtags</Text>
                  <View style={styles.fieldBlockBox}>
                    <Text style={styles.fieldBlockValue}>{e.hashtags}</Text>
                  </View>
                </View>
              )}

              {e.documentos && e.documentos.length > 0 && (
                <View style={styles.fieldBlock}>
                  <Text style={styles.fieldBlockLabel}>
                    Documentos ({e.documentos.length})
                  </Text>
                  <View style={styles.fieldBlockBox}>
                    {e.documentos.map((d) => (
                      <Text key={d.id} style={styles.fieldBlockValue}>
                        {d.nome} ({d.tipo}){d.nota ? ` — nota ${d.nota} de 5` : ''}
                      </Text>
                    ))}
                  </View>
                </View>
              )}

              {e.modificacoes && (
                <View style={styles.fieldBlock}>
                  <Text style={styles.fieldBlockLabel}>Modificações solicitadas</Text>
                  <View style={styles.fieldBlockBox}>
                    <Text style={styles.fieldBlockValue}>{e.modificacoes}</Text>
                  </View>
                </View>
              )}

              {((e.imagensProcessadas && e.imagensProcessadas.length > 0) ||
                (e.imagens && e.imagens.length > 0)) && (
                <View style={styles.fieldBlock}>
                  <Text style={styles.fieldBlockLabel}>
                    Imagens ({e.imagensProcessadas?.length || e.imagens?.length || 0})
                  </Text>
                  {e.imagensProcessadas && e.imagensProcessadas.length > 0 ? (
                    <View style={styles.imagemGrid}>
                      {e.imagensProcessadas.map((img, idx) => (
                        // eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf/renderer Image, não HTML
                        <Image key={idx} src={img.thumbnail} style={styles.imagem} />
                      ))}
                    </View>
                  ) : (
                    e.imagens?.map((url, idx) => (
                      <View key={idx} style={styles.imagemFalha}>
                        <Text>Imagem indisponível: {url}</Text>
                      </View>
                    ))
                  )}
                </View>
              )}
            </View>

            <Text style={styles.histTitle}>Histórico ({hist.length})</Text>
            {hist.length === 0 ? (
              <Text style={{ fontSize: 9, color: C.textMuted }}>Nenhuma alteração registrada.</Text>
            ) : (
              hist.map((a) => (
                <View key={a.id} style={styles.histItem} wrap={false}>
                  <Text style={styles.histData}>{formatarDataHoraPtBr(a.criado_em)}</Text>
                  <Text style={styles.histUsuario}>{a.usuarios?.nome || '—'}</Text>
                  <Text style={styles.histCampos}>{camposAlterados(a.diff)}</Text>
                </View>
              ))
            )}

            <Footer texto={footerTexto} />
          </Page>
        )
      })}
    </Document>
  )
}
