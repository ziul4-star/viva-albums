'use client';
import { useRef, useState } from 'react';
import type { ProofSessionView } from '@/lib/album/types';
import { SpreadView } from '@/components/SpreadView';

const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'Rascunho', cls: 'bg-stone-200 text-stone-700' },
  in_review: { label: 'Em revisão', cls: 'bg-sky-100 text-sky-800' },
  changes_requested: { label: 'Alterações pedidas', cls: 'bg-rose-100 text-rose-800' },
  approved: { label: 'Aprovado', cls: 'bg-emerald-100 text-emerald-800' },
  archived: { label: 'Arquivado', cls: 'bg-stone-200 text-stone-600' },
};

export function ProofViewer({ token, initial }: { token: string; initial: ProofSessionView }) {
  const [session, setSession] = useState(initial);
  const [i, setI] = useState(0);
  const [pin, setPin] = useState<{ x: number; y: number } | null>(null);
  const [text, setText] = useState('');
  const [name, setName] = useState(() => (typeof window !== 'undefined' ? (window.localStorage.getItem('lamina-proof-name') ?? '') : ''));
  const [type, setType] = useState<'change_request' | 'question'>('change_request');
  const [busy, setBusy] = useState(false);
  const [confirmApproveAll, setConfirmApproveAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const touchX = useRef<number | null>(null);

  const spreads = session.snapshot.spreads;
  const sp = spreads[Math.min(i, spreads.length - 1)];
  const comments = sp ? session.comments.filter((c) => c.spreadId === sp.spreadId) : [];
  const approvedCount = spreads.filter((s) => s.status === 'approved').length;
  const status = STATUS[session.status] ?? STATUS.in_review;

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/proof/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = (await r.json()) as { session?: ProofSessionView; error?: string };
      if (!r.ok || !j.session) throw new Error(j.error ?? 'Erro');
      setSession(j.session);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const go = (d: number) => {
    setPin(null);
    setI((v) => Math.max(0, Math.min(spreads.length - 1, v + d)));
  };

  if (!sp) {
    return <main className="flex min-h-dvh items-center justify-center bg-stone-100 text-stone-600">Este álbum ainda não tem páginas publicadas.</main>;
  }

  return (
    <main className="min-h-dvh bg-stone-100 text-stone-900">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-bold">{session.albumName}</h1>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-stone-500">
              <span className={`rounded-full px-2 py-0.5 font-semibold ${status.cls}`}>{status.label}</span>
              <span>
                {approvedCount}/{spreads.length} páginas aprovadas · versão {session.publishedVersion}
              </span>
            </div>
          </div>
          {confirmApproveAll && session.status !== 'approved' ? (
            <div className="flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs">
              <span className="font-semibold text-emerald-900">Aprovar o álbum inteiro?</span>
              <button
                disabled={busy}
                onClick={async () => {
                  await post({ action: 'approve', all: true });
                  setConfirmApproveAll(false);
                }}
                className="rounded-full bg-emerald-600 px-3 py-1 font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Confirmar
              </button>
              <button
                disabled={busy}
                onClick={() => setConfirmApproveAll(false)}
                className="rounded-full bg-stone-200 px-3 py-1 font-semibold text-stone-700 hover:bg-stone-300"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              disabled={busy || session.status === 'approved'}
              onClick={() => setConfirmApproveAll(true)}
              className="rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow hover:bg-emerald-500 disabled:opacity-50"
            >
              {session.status === 'approved' ? '✓ Álbum aprovado' : 'Aprovar tudo'}
            </button>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-3 py-4 md:px-4">
        <div
          className="relative"
          onTouchStart={(e) => (touchX.current = e.touches[0]?.clientX ?? null)}
          onTouchEnd={(e) => {
            const start = touchX.current;
            const end = e.changedTouches[0]?.clientX;
            touchX.current = null;
            if (start === null || end === undefined) return;
            if (Math.abs(end - start) > 60) go(end < start ? 1 : -1);
          }}
        >
          <SpreadView
            spread={sp.spread}
            geometry={sp.geometry}
            images={session.snapshot.images}
            background={session.snapshot.background}
            level={1}
            className="mx-auto w-full cursor-crosshair shadow-xl"
            onBackgroundClick={(pos) => setPin(pos)}
            onFrameClick={(_f, e) => {
              const host = (e.currentTarget as HTMLElement).parentElement;
              if (!host) return;
              const r = host.getBoundingClientRect();
              setPin({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
            }}
          >
            {comments.map((c, k) => (
              <div
                key={c.id}
                className={`pointer-events-none absolute -translate-x-1/2 -translate-y-full ${c.stale || c.resolved ? 'opacity-40' : ''}`}
                style={{ left: `${c.anchor.x * 100}%`, top: `${c.anchor.y * 100}%` }}
              >
                <div className="rounded-full rounded-bl-none bg-sky-600 px-2 py-0.5 text-[11px] font-bold text-white shadow">{k + 1}</div>
              </div>
            ))}
            {pin ? (
              <div className="pointer-events-none absolute -translate-x-1/2 -translate-y-full" style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}>
                <div className="animate-bounce rounded-full rounded-bl-none bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white shadow">+</div>
              </div>
            ) : null}
          </SpreadView>
          <button onClick={() => go(-1)} disabled={i === 0} className="absolute left-1 top-1/2 -translate-y-1/2 rounded-full bg-white/90 px-3 py-2 text-lg shadow disabled:opacity-0 md:-left-5">
            ‹
          </button>
          <button
            onClick={() => go(1)}
            disabled={i >= spreads.length - 1}
            className="absolute right-1 top-1/2 -translate-y-1/2 rounded-full bg-white/90 px-3 py-2 text-lg shadow disabled:opacity-0 md:-right-5"
          >
            ›
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="font-semibold">{sp.label}</span>
          <span className="text-xs text-stone-500">versão {sp.version}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[sp.status === 'pending' ? 'draft' : sp.status]?.cls ?? ''}`}>
            {sp.status === 'approved' ? 'Aprovada' : sp.status === 'changes_requested' ? 'Alterações pedidas' : 'Aguardando você'}
          </span>
          <button
            disabled={busy || sp.status === 'approved'}
            onClick={() => void post({ action: 'approve', spreadId: sp.spreadId })}
            className="ml-auto rounded-full border border-emerald-600 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-40"
          >
            ✓ Aprovar esta página
          </button>
        </div>

        <div className="mt-3 flex gap-2 overflow-x-auto pb-2">
          {spreads.map((s, k) => (
            <button
              key={s.spreadId}
              onClick={() => {
                setPin(null);
                setI(k);
              }}
              className={`relative shrink-0 overflow-hidden rounded ${k === i ? 'ring-2 ring-stone-900' : 'opacity-70 hover:opacity-100'}`}
              style={{ height: 48, width: (48 * s.geometry.trimW) / s.geometry.trimH }}
            >
              <SpreadView spread={s.spread} geometry={s.geometry} images={session.snapshot.images} background={session.snapshot.background} level={0} className="pointer-events-none" />
              <span
                className={`absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full ring-1 ring-white ${
                  s.status === 'approved' ? 'bg-emerald-500' : s.status === 'changes_requested' ? 'bg-rose-500' : 'bg-stone-300'
                }`}
              />
            </button>
          ))}
        </div>

        <section className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold">{pin ? 'Novo comentário no ponto marcado' : 'Comentar'}</h2>
            <p className="mt-1 text-xs text-stone-500">Toque na foto para marcar o lugar exato do comentário.</p>
            <div className="mt-3 flex gap-2 text-xs">
              {(
                [
                  ['change_request', 'Pedir alteração'],
                  ['question', 'Dúvida'],
                ] as const
              ).map(([v, l]) => (
                <button key={v} onClick={() => setType(v)} className={`rounded-full px-3 py-1.5 font-semibold ${type === v ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>
                  {l}
                </button>
              ))}
            </div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Seu nome"
              maxLength={80}
              className="mt-3 w-full rounded-lg border border-stone-200 px-3 py-2 text-sm outline-none focus:border-stone-500"
            />
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Ex.: trocar esta foto por uma com os padrinhos"
              maxLength={2000}
              rows={3}
              className="mt-2 w-full rounded-lg border border-stone-200 px-3 py-2 text-sm outline-none focus:border-stone-500"
            />
            {error ? <div className="mt-2 text-xs text-rose-600">{error}</div> : null}
            <button
              disabled={busy || !text.trim()}
              onClick={async () => {
                window.localStorage.setItem('lamina-proof-name', name);
                const ok = await post({ action: 'comment', spreadId: sp.spreadId, x: pin?.x ?? 0.5, y: pin?.y ?? 0.5, authorName: name, text, type });
                if (ok) {
                  setText('');
                  setPin(null);
                }
              }}
              className="mt-2 w-full rounded-lg bg-stone-900 py-2.5 text-sm font-bold text-white disabled:opacity-40"
            >
              Enviar comentário
            </button>
          </div>
          <div className="rounded-xl bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold">Comentários desta página ({comments.length})</h2>
            <ul className="mt-3 space-y-2">
              {comments.length === 0 ? <li className="text-xs text-stone-500">Nenhum comentário.</li> : null}
              {comments.map((c, k) => (
                <li key={c.id} className={`rounded-lg bg-stone-50 p-3 text-sm ${c.resolved ? 'opacity-60' : ''}`}>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                    <span className="rounded-full bg-sky-600 px-1.5 font-bold text-white">{k + 1}</span>
                    <b className="text-stone-700">{c.authorName}</b>
                    <span>{c.type === 'change_request' ? 'pediu alteração' : 'perguntou'}</span>
                    {c.stale ? <span className="rounded bg-amber-100 px-1.5 text-amber-800">feito sobre versão anterior</span> : null}
                    {c.resolved ? <span className="rounded bg-emerald-100 px-1.5 text-emerald-800">resolvido</span> : null}
                  </div>
                  <p className="mt-1 text-stone-800">{c.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </main>
  );
}
