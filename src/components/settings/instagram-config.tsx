'use client'

import { useCallback, useEffect, useState } from 'react'
import { Camera, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type { InstagramConfig as InstagramConfigType } from '@/types'

export function InstagramConfig() {
  const [loading, setLoading] = useState(true)
  const [configured, setConfigured] = useState(false)
  const [config, setConfig] = useState<InstagramConfigType | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/instagram/config')
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Falha ao carregar o Instagram.')
      setConfigured(Boolean(data.configured))
      setConfig(data.config ?? null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao carregar o Instagram.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function disconnect() {
    if (!window.confirm('Desconectar o Instagram deste CRM?')) return
    setBusy(true)
    try {
      const res = await fetch('/api/instagram/config', { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Não foi possível desconectar.')
      toast.success('Instagram desconectado.')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível desconectar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-primary/10 p-2 text-primary">
          <Camera className="h-5 w-5" />
        </div>
        <div>
          <h2 className="font-semibold text-foreground">Instagram</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Directs e comentários na mesma caixa de entrada. O GPT só sugere;
            nada é enviado sem aprovação.
          </p>
        </div>
      </div>

      {loading ? (
        <p className="mt-5 text-sm text-muted-foreground">Carregando…</p>
      ) : config ? (
        <div className="mt-5 space-y-4">
          <div className="rounded-lg bg-muted/60 p-4 text-sm">
            <p className="font-medium text-foreground">
              @{config.username || config.instagram_user_id}
            </p>
            <p className="mt-1 text-muted-foreground">
              Status: {config.status === 'connected' ? 'conectado' : config.status}
              {config.token_expires_at
                ? ` · token até ${new Date(config.token_expires_at).toLocaleDateString('pt-BR')}`
                : ' · token sem expiração'}
            </p>
            {config.last_error && (
              <p className="mt-2 text-amber-600 dark:text-amber-400">{config.last_error}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {configured && (
              <a
                href="/api/instagram/connect"
                className="inline-flex h-8 items-center justify-center rounded-lg border border-border bg-background px-2.5 text-sm font-medium hover:bg-muted"
              >
                <RefreshCw className="mr-2 h-4 w-4" /> Reconectar
              </a>
            )}
            <Button variant="destructive" onClick={disconnect} disabled={busy}>
              <Trash2 className="mr-2 h-4 w-4" /> Desconectar
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {!configured && (
            <p className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
              Falta configurar o app da Meta no servidor antes de conectar.
            </p>
          )}
          {configured ? (
            <a
              href="/api/instagram/connect"
              className="inline-flex h-8 items-center justify-center rounded-lg bg-primary px-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/80"
            >
              Conectar Instagram
            </a>
          ) : (
            <Button disabled>Conectar Instagram</Button>
          )}
        </div>
      )}
    </section>
  )
}
