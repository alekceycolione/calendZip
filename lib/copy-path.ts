'use client'

import { toast } from 'sonner'

export async function copiarCaminho(path: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(path)
    toast.success('Caminho copiado!', {
      description: 'Cole no Finder/Explorer ou no player para abrir o vídeo.',
    })
  } catch {
    // Fallback pra browsers sem Clipboard API
    const ta = document.createElement('textarea')
    ta.value = path
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    try {
      document.execCommand('copy')
      toast.success('Caminho copiado!', {
        description: 'Cole no Finder/Explorer ou no player para abrir o vídeo.',
      })
    } catch {
      toast.error('Não foi possível copiar', {
        description: 'Selecione e copie manualmente: ' + path,
      })
    } finally {
      document.body.removeChild(ta)
    }
  }
}
