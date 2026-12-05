'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

const DATASETS = [
  { id: 'stock', title: 'Demo de casamento', desc: '~70 fotos reais (Pexels) em 4 momentos, com recortes e bursts. Auto Build já aplicado.' },
  { id: 'fixture', title: 'Fixture sintética', desc: '36 fotos geradas com rostos em posição conhecida: testa dobra, crop por rosto e safe zone.' },
  { id: 'empty', title: 'Vazio', desc: 'Importe suas próprias fotos (JPEG/PNG/WebP).' },
] as const;

export function NewProjectForm({ labs }: { labs: { id: string; label: string }[] }) {
  const router = useRouter();
  const [name, setName] = useState('Ana & Pedro — Casamento');
  const [lab, setLab] = useState(labs.find((l) => l.id === 'example_layflat_30x30_br')?.id ?? labs[0]?.id ?? '');
  const [dataset, setDataset] = useState<string>('stock');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, labSpecId: lab, dataset }),
      });
      const j = (await r.json()) as { id?: string; error?: string };
      if (!r.ok || !j.id) throw new Error(j.error ?? 'Falha ao criar');
      router.push(`/projects/${j.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao criar');
      setBusy(false);
    }
  };

  return (
    <div className="mt-5 space-y-4">
      <label className="block text-sm">
        <span className="text-neutral-300">Nome do álbum</span>
        <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 outline-none focus:border-amber-500" />
      </label>
      <label className="block text-sm">
        <span className="text-neutral-300">Perfil de laboratório</span>
        <select value={lab} onChange={(e) => setLab(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 outline-none focus:border-amber-500">
          {labs.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm text-neutral-300">Fotos</legend>
        {DATASETS.map((d) => (
          <label
            key={d.id}
            className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm transition ${dataset === d.id ? 'border-amber-500 bg-amber-500/10' : 'border-neutral-800 hover:border-neutral-600'}`}
          >
            <input type="radio" name="dataset" value={d.id} checked={dataset === d.id} onChange={() => setDataset(d.id)} className="mt-1 accent-amber-500" />
            <span>
              <span className="font-semibold">{d.title}</span>
              <span className="mt-0.5 block text-xs text-neutral-400">{d.desc}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {error ? <div className="rounded bg-red-900/50 px-3 py-2 text-xs text-red-200">{error}</div> : null}
      <button onClick={create} disabled={busy || !lab} className="w-full rounded-lg bg-amber-500 py-2.5 text-sm font-bold text-neutral-950 hover:bg-amber-400 disabled:opacity-50">
        {busy ? 'Montando o álbum…' : 'Criar e abrir o editor'}
      </button>
    </div>
  );
}

export function DeleteProjectButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (confirming) {
    return (
      <div className="absolute right-2 top-2 z-10 flex items-center gap-1 rounded-md border border-red-700/60 bg-neutral-950/95 px-2 py-1 text-xs shadow-lg">
        <span className="text-neutral-300" title={`Excluir "${name}"?`}>
          Excluir?
        </span>
        <button
          disabled={deleting}
          onClick={async (e) => {
            e.preventDefault();
            e.stopPropagation();
            setDeleting(true);
            await fetch(`/api/projects/${id}`, { method: 'DELETE' });
            router.refresh();
          }}
          className="rounded bg-red-600 px-1.5 py-0.5 font-semibold text-white hover:bg-red-500 disabled:opacity-50"
        >
          {deleting ? '…' : 'Sim'}
        </button>
        <button
          disabled={deleting}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setConfirming(false);
          }}
          className="rounded bg-neutral-800 px-1.5 py-0.5 text-neutral-300 hover:bg-neutral-700"
        >
          Não
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setConfirming(true);
      }}
      className="absolute right-3 top-3 rounded px-1.5 text-xs text-neutral-500 opacity-0 transition hover:bg-red-900/50 hover:text-red-300 group-hover:opacity-100"
      title={`Excluir "${name}"`}
    >
      excluir
    </button>
  );
}

