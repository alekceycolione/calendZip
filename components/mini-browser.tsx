'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ExternalLink,
  Lock,
  Monitor,
  RotateCw,
  Smartphone,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import type { ProporcaoFormato } from '@/lib/proporcoes'

/**
 * Mini navegador para visualizar documentos HTML enviados como artefatos da
 * postagem.
 *
 * Por que existe: o preview anterior usava `<iframe sandbox="">`, que bloqueia
 * scripts. HTMLs de postagem normalmente têm layout/animação dependentes de JS,
 * então a prévia ficava visualmente diferente do que o cliente veria de fato
 * no navegador.
 *
 * Decisões de segurança:
 * - `sandbox="allow-scripts allow-same-origin"` — sem isso o HTML renderiza
 *   "quebrado". O bucket `postagens` já é público (migration 0006), então a
 *   URL do documento não é segredo; o conteúdo é artefato enviado pelo admin
 *   e revisado pelo próprio cliente.
 * - `allow-popups` fica FORA do sandbox: o iframe não pode abrir janelas.
 * - O `iframe` não tem acesso ao `postMessage` do app (sem listener).
 *
 * Controles:
 * - Barra de URL (mostra o nome do arquivo; não é editável — é só visual)
 * - Recarregar
 * - Zoom (50% / 75% / 100% / 125%)
 * - Viewport desktop (largura total) vs mobile (390px, simulando iPhone)
 * - Abrir em nova aba (sai do sandbox, roda 100% como no navegador)
 */

const ZOOMS = [50, 75, 100, 125] as const
type Zoom = (typeof ZOOMS)[number]

const LARGURA_MOBILE = 390
const ALTURA_MINIMA = 420

/** Altura máxima da área de visualização (o frame ajusta a largura nela). */
export const ALTURA_MAXIMA_PREVIEW = 560

export type MiniBrowserProps = {
  /** URL pública do documento HTML (bucket `postagens`). */
  src: string
  /** Nome original do arquivo — exibido na barra de URL. */
  nome: string
  /**
   * Proporção da plataforma (ex: 4:5 post, 9:16 reel). Quando informada,
   * o modo inicial é "Formato": o HTML renderiza num frame com essa
   * proporção, ajustado para caber na altura máxima — como o post
   * aparecerá no Instagram.
   */
  proporcao?: ProporcaoFormato | null
  className?: string
}

function formatZoom(z: Zoom): string {
  return `${z}%`
}

/**
 * Extrai um "host" legível a partir da URL do Supabase para a barra de URL.
 * Ex: https://xyz.supabase.co/storage/v1/object/public/postagens/a/b.html
 *   → postagens/a/b.html
 */
/**
 * Converte a URL publica do bucket "postagens" na rota `/api/documentos/...`.
 *
 * Necessario porque o CDN do Supabase Storage serve os arquivos como
 * `text/plain` (com `nosniff`), o que faz o navegador mostrar o codigo-fonte
 * do HTML em vez de renderizar. A rota devolve `text/html` de verdade.
 */
export function urlDoDocumento(src: string): string {
  try {
    const url = new URL(src)
    const partes = url.pathname.split('/').filter(Boolean)
    const bucket = partes.indexOf('postagens')
    if (bucket >= 0) {
      const resto = partes.slice(bucket + 1)
      if (resto.length > 0) {
        return '/api/documentos/' + resto.map(encodeURIComponent).join('/')
      }
    }
  } catch {
    // URL invalida — usa a original.
  }
  return src
}

function rotuloUrl(src: string, nome: string): string {
  try {
    const url = new URL(src)
    const partes = url.pathname.split('/').filter(Boolean)
    const bucket = partes.indexOf('postagens')
    const resto = bucket >= 0 ? partes.slice(bucket + 1) : partes
    if (resto.length > 0) return resto.join('/')
  } catch {
    // URL inválida — cai no nome do arquivo.
  }
  return nome
}

type Modo = 'formato' | 'desktop' | 'mobile'

export function MiniBrowser({ src, nome, proporcao, className }: MiniBrowserProps) {
  const [zoom, setZoom] = useState<Zoom>(100)
  const [modo, setModo] = useState<Modo>(proporcao ? 'formato' : 'desktop')
  const [reloadKey, setReloadKey] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)

  // Tamanho (em px de layout) que o iframe deve ter para preencher o
  // container depois de aplicado o zoom.
  const [iframeSize, setIframeSize] = useState({ largura: '100%', altura: '100%' })

  // Tamanho visual do frame no modo "formato" (proporcao da plataforma).
  const [frameSize, setFrameSize] = useState<{ largura: number; altura: number } | null>(null)

  // Zoom visual total aplicado ao wrapper (fit do formato x zoom do usuario).
  const [zoomVisual, setZoomVisual] = useState(1)

  const recarregar = useCallback(() => {
    setReloadKey((k) => k + 1)
  }, [])

  const zoomAnterior = ZOOMS[ZOOMS.indexOf(zoom) - 1]
  const zoomProximo = ZOOMS[ZOOMS.indexOf(zoom) + 1]

  const ajustarZoom = useCallback((direcao: -1 | 1) => {
    setZoom((atual) => {
      const indice = ZOOMS.indexOf(atual)
      const novo = indice + direcao
      if (novo < 0 || novo >= ZOOMS.length) return atual
      return ZOOMS[novo]
    })
  }, [])

  // Suporta Ctrl/Cmd + e Ctrl/Cmd - para zoom (como no navegador).
  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent) => {
      if (!evento.metaKey && !evento.ctrlKey) return
      if (evento.key === '=' || evento.key === '+') {
        evento.preventDefault()
        ajustarZoom(1)
      } else if (evento.key === '-') {
        evento.preventDefault()
        ajustarZoom(-1)
      } else if (evento.key === '0') {
        evento.preventDefault()
        setZoom(100)
      }
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [ajustarZoom])

  const rotulo = rotuloUrl(src, nome)

  // URL servida pela rota do app (Content-Type correto para renderizar).
  const urlProxied = urlDoDocumento(src)

  // Fator de escala do zoom (1 = 100%).
  const escala = zoom / 100

  // Mede a area/container para dimensionar o iframe em px de layout =
  // visual / zoom. Precisa ser em px (e nao %) porque `zoom` ja escala a
  // caixa do wrapper: um percentual resolveria contra o tamanho JA escalado
  // e o iframe colapsaria.
  useEffect(() => {
    const area = areaRef.current
    const frame = containerRef.current
    if (!area) return

    const medir = () => {
      if (modo === 'formato' && proporcao) {
        // Frame com a proporcao da plataforma. O tamanho base cabe na altura
        // maxima (ou na largura disponivel) e o zoom do usuario multiplica o
        // frame inteiro — entao "dar zoom" aumenta o quadro visivelmente e a
        // area rola quando ele ultrapassa o espaco.
        const avail = area.getBoundingClientRect()
        if (!avail.width) return
        const maxW = Math.max(120, avail.width - 16) // p-2 dos dois lados
        const larguraBase = Math.min(
          maxW,
          (ALTURA_MAXIMA_PREVIEW * proporcao.largura) / proporcao.altura
        )
        const alturaBase = (larguraBase * proporcao.altura) / proporcao.largura
        const largura = larguraBase * escala
        const altura = alturaBase * escala
        setFrameSize({ largura, altura })

        // O iframe mantem o viewport da plataforma (ex: 1080x1350) em px de
        // layout e e escalado visualmente pelo zoom — a arte nunca reflowa,
        // so muda de tamanho, como uma imagem.
        const vz = largura / proporcao.largura
        setZoomVisual(vz)
        setIframeSize({
          largura: `${proporcao.largura}px`,
          altura: `${proporcao.altura}px`,
        })
        return
      }

      if (!frame) return
      // getBoundingClientRect devolve o tamanho VISUAL do container (ja
      // livre do zoom do wrapper filho). O iframe precisa de px de LAYOUT
      // = visual / zoom, porque o `zoom` do wrapper multiplica sua caixa.
      const { width: largura, height: altura } = frame.getBoundingClientRect()
      if (!largura || !altura) return
      setZoomVisual(escala)
      setFrameSize(null)
      setIframeSize({
        largura: `${largura / escala}px`,
        altura: `${altura / escala}px`,
      })
    }

    medir()

    const observer = new ResizeObserver(medir)
    observer.observe(area)
    if (frame && frame !== area) observer.observe(frame)
    return () => observer.disconnect()
  }, [escala, modo, proporcao])

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border bg-muted/40 shadow-sm',
        className
      )}
    >
      {/* ---------- Barra de ferramentas ---------- */}
      <div className="flex items-center gap-1.5 border-b bg-muted/60 px-2 py-1.5">
        <button
          type="button"
          onClick={recarregar}
          title="Recarregar"
          aria-label="Recarregar documento"
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
        >
          <RotateCw className="size-3.5" />
        </button>

        {/* ---------- Barra de URL ---------- */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border bg-background px-2 py-1">
          <Lock className="size-3 shrink-0 text-muted-foreground" />
          <span
            className="truncate font-mono text-[11px] text-muted-foreground"
            title={rotulo}
          >
            {rotulo}
          </span>
        </div>

        {/* ---------- Zoom ---------- */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => ajustarZoom(-1)}
            disabled={zoomAnterior === undefined}
            title="Diminuir zoom"
            aria-label="Diminuir zoom"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            <ZoomOut className="size-3.5" />
          </button>
          <span className="w-10 text-center font-mono text-[11px] tabular-nums text-muted-foreground">
            {formatZoom(zoom)}
          </span>
          <button
            type="button"
            onClick={() => ajustarZoom(1)}
            disabled={zoomProximo === undefined}
            title="Aumentar zoom"
            aria-label="Aumentar zoom"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            <ZoomIn className="size-3.5" />
          </button>
        </div>

        {/* ---------- Viewport formato/desktop/mobile ---------- */}
        <div className="flex shrink-0 items-center gap-0.5">
          {proporcao && (
            <button
              type="button"
              onClick={() => setModo('formato')}
              title={`Formato da plataforma (${proporcao.rotulo})`}
              aria-label={`Visualizar no formato da plataforma (${proporcao.rotulo})`}
              aria-pressed={modo === 'formato'}
              className={cn(
                'inline-flex h-7 min-w-9 items-center justify-center rounded-md px-1.5 font-mono text-[10px] font-medium transition-colors',
                modo === 'formato'
                  ? 'bg-foreground/10 text-foreground'
                  : 'text-muted-foreground hover:bg-foreground/10 hover:text-foreground'
              )}
            >
              {proporcao.ratio}
            </button>
          )}
          <button
            type="button"
            onClick={() => setModo('desktop')}
            title="Desktop"
            aria-label="Visualizar como desktop"
            aria-pressed={modo === 'desktop'}
            className={cn(
              'inline-flex size-7 items-center justify-center rounded-md transition-colors',
              modo === 'desktop'
                ? 'bg-foreground/10 text-foreground'
                : 'text-muted-foreground hover:bg-foreground/10 hover:text-foreground'
            )}
          >
            <Monitor className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setModo('mobile')}
            title="Mobile"
            aria-label="Visualizar como mobile"
            aria-pressed={modo === 'mobile'}
            className={cn(
              'inline-flex size-7 items-center justify-center rounded-md transition-colors',
              modo === 'mobile'
                ? 'bg-foreground/10 text-foreground'
                : 'text-muted-foreground hover:bg-foreground/10 hover:text-foreground'
            )}
          >
            <Smartphone className="size-3.5" />
          </button>
        </div>

        {/* ---------- Abrir em nova aba ---------- */}
        <a
          href={urlProxied}
          target="_blank"
          rel="noreferrer"
          title="Abrir em nova aba (sem sandbox)"
          aria-label="Abrir documento em nova aba"
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
        >
          <ExternalLink className="size-3.5" />
        </a>
      </div>

      {/* ---------- Área de visualização ---------- */}
      <div ref={areaRef} className="flex justify-center overflow-auto bg-muted/40 p-2">
        <div
          ref={containerRef}
          className={cn(
            'relative overflow-hidden rounded-md border bg-white shadow-sm transition-all',
            modo === 'desktop' ? 'w-full' : 'shrink-0'
          )}
          style={{
            // "Viewport" do navegador em pixels de CSS: no formato, o frame
            // da plataforma; no mobile, 390px fixos; no desktop, a largura
            // disponível. Dar zoom NAO muda a largura da janela (como no
            // navegador real).
            width: modo === 'formato' && frameSize ? frameSize.largura : modo === 'mobile' ? LARGURA_MOBILE : '100%',
            height: modo === 'formato' && frameSize ? frameSize.altura : ALTURA_MINIMA,
          }}
        >
          {/*
            O zoom usa a propriedade CSS `zoom` (nao `transform`) para que o
            texto seja renderizado no tamanho final e `vw`/`vh`/media queries do
            HTML reajam de verdade — como no zoom de um navegador real.

            Como `zoom` tambem escala a caixa, o iframe e dimensionado em px de
            layout = container / zoom. Precisa ser em px (e nao em %): um
            `calc(100% / zoom)` resolveria contra a caixa JA escalada pelo
            `zoom` e o iframe colapsaria. Estrutura validada com Playwright.
          */}
          <div
            className="absolute inset-0"
            style={{ zoom: zoomVisual }}
          >
            <iframe
              key={reloadKey}
              src={urlProxied}
              title={`Prévia de ${nome}`}
              sandbox="allow-scripts allow-same-origin"
              className="block border-0"
              style={{
                width: iframeSize.largura,
                height: iframeSize.altura,
              }}
            />
          </div>
        </div>
      </div>

      {/* ---------- Rodapé ---------- */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/60 px-2.5 py-1.5">
        <p className="text-[11px] text-muted-foreground">
          {modo === 'formato' && proporcao && frameSize
            ? `Frame ${proporcao.largura}×${proporcao.altura} ajustado a ${Math.round(frameSize.largura)}×${Math.round(frameSize.altura)}px`
            : modo === 'mobile'
              ? `Viewport ${LARGURA_MOBILE}px (mobile)`
              : 'Viewport completo (desktop)'}
          {zoom !== 100 && ` · zoom ${formatZoom(zoom)}`}
        </p>
        <p className="text-[11px] text-muted-foreground">
          Scripts ativos — o HTML roda como no navegador.
        </p>
      </div>
    </div>
  )
}
