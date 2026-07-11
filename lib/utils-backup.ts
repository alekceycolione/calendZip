export function slugifyCliente(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '')
    .slice(0, 60)
}

export function formatarPeriodoArquivo(inicio: string, fim: string): string {
  return `${inicio}_${fim}`
}

export function formatarDataPtBr(data: string): string {
  const d = new Date(data + 'T00:00:00')
  if (Number.isNaN(d.getTime())) return data
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function formatarDataHoraPtBr(dataIso: string): string {
  const d = new Date(dataIso)
  if (Number.isNaN(d.getTime())) return dataIso
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function nomeArquivoBackup(clienteNome: string, inicio: string, fim: string): string {
  return `backup-${slugifyCliente(clienteNome)}-${formatarPeriodoArquivo(inicio, fim)}.zip`
}

export function nomeArquivoJsonBackup(clienteNome: string, inicio: string, fim: string): string {
  return `backup-${slugifyCliente(clienteNome)}-${formatarPeriodoArquivo(inicio, fim)}.json`
}

export type BackupJsonEntrada = {
  id: string
  numero: number
  data_post: string
  plataforma: string | null
  pilar: string | null
  tema: string | null
  objetivo: string | null
  formato: string | null
  gancho: string | null
  legenda: string | null
  cta: string | null
  compliance: string | null
  status: string
  imagens: string[] | null
  created_at: string
  updated_at: string
}

export type BackupJsonAlteracao = {
  id: string
  entrada_id: string
  usuario_id: string | null
  diff: Record<string, { de: unknown; para: unknown }>
  criado_em: string
}

export type BackupJson = {
  version: '1.0'
  tipo: 'calendZip-backup'
  geradoEm: string
  geradoPor: string
  cliente: {
    id: string
    nome: string
  }
  calendario: {
    id: string
    titulo: string
    cliente_id: string
  }
  periodo: {
    inicio: string
    fim: string
  }
  stats: {
    totalEntradas: number
    totalAlteracoes: number
    totalImagensReferenciadas: number
  }
  entradas: BackupJsonEntrada[]
  alteracoes: BackupJsonAlteracao[]
  notas: string[]
}

export function gerarJsonBackup(args: {
  cliente: { id: string; nome: string }
  calendario: { id: string; titulo: string; cliente_id: string }
  periodo: { inicio: string; fim: string }
  geradoEm: string
  geradoPor: string
  entradas: BackupJsonEntrada[]
  alteracoes: BackupJsonAlteracao[]
}): BackupJson {
  return {
    version: '1.0',
    tipo: 'calendZip-backup',
    geradoEm: args.geradoEm,
    geradoPor: args.geradoPor,
    cliente: args.cliente,
    calendario: args.calendario,
    periodo: args.periodo,
    stats: {
      totalEntradas: args.entradas.length,
      totalAlteracoes: args.alteracoes.length,
      totalImagensReferenciadas: args.entradas.reduce(
        (acc, e) => acc + (e.imagens?.length || 0),
        0
      ),
    },
    entradas: args.entradas,
    alteracoes: args.alteracoes,
    notas: [
      'Para restaurar: insira as entradas com seus IDs originais no calendario_id indicado.',
      'Insira as alteracoes com seus IDs originais referenciando entrada_id e usuario_id.',
      'O PDF deste backup contém as imagens em qualidade reduzida; os arquivos originais estão na pasta images/ deste ZIP.',
      'As URLs no campo "imagens" apontam para o Supabase Storage e podem ter sido removidas; use a pasta images/ para restauração completa.',
    ],
  }
}
