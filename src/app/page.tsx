import Link from 'next/link';
import { ensureLabs, listProjects } from '@/lib/server/repo';
import { DeleteProjectButton, NewProjectForm } from '@/components/HomeClient';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [labs, projects] = await Promise.all([ensureLabs(), listProjects()]);
  return (
    <main className="min-h-dvh bg-[radial-gradient(ellipse_at_top,#1f1f1f_0%,#0a0a0a_60%)]">
      <div className="mx-auto max-w-6xl px-6 py-10">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.3em] text-amber-400">Lâmina · spike Fase 0</div>
            <h1 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">Do ensaio ao álbum aprovado, sem pensar em grid, margem ou sangria.</h1>
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-neutral-400">
              Implementação de referência do documento de contexto (v2). Motor de layout com árvores guilhotina (contagem de Schröder), modelo afim exato, preenchimento
              controlado, divisão por página e score com dobra e rostos. Inclui Auto Build, perfis de laboratório, validação de pré-impressão, undo/redo por patches e
              cloud proofing versionado.
            </p>
          </div>
          <Link href="/docs" className="rounded-lg border border-neutral-700 px-4 py-2 text-sm font-semibold hover:border-amber-400 hover:text-amber-300">
            📄 Documento de contexto v2 →
          </Link>
        </header>

        <section className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,420px)_1fr]">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/70 p-6">
            <h2 className="text-lg font-semibold">Novo álbum</h2>
            <p className="mt-1 text-xs text-neutral-400">Os perfis são ilustrativos ([VERIFICAR]): nenhum valor foi validado com laboratório real.</p>
            <NewProjectForm labs={labs.map((l) => ({ id: l.id, label: `${l.productName} — ${l.labName}` }))} />
          </div>

          <div>
            <h2 className="mb-3 text-lg font-semibold">Projetos</h2>
            {projects.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-700 p-10 text-center text-sm text-neutral-400">
                Nenhum projeto ainda. Crie um com o <b>demo de casamento</b> para ver o Auto Build em ação.
              </div>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {projects.map((p) => (
                  <li key={p.id} className="group relative rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 transition hover:border-amber-500/60">
                    <Link href={`/projects/${p.id}`} className="block">
                      <div className="font-semibold group-hover:text-amber-300">{p.name}</div>
                      <div className="mt-1 text-xs text-neutral-400">{p.productName}</div>
                      <div className="mt-3 flex gap-4 text-xs text-neutral-500">
                        <span>{p.spreads} spreads</span>
                        <span>{p.images} fotos</span>
                        <span>{new Date(p.updatedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                      </div>
                    </Link>
                    <DeleteProjectButton id={p.id} name={p.name} />
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-8 grid gap-3 text-xs text-neutral-400 sm:grid-cols-3">
              {[
                ['←/→', 'cicla variações de layout do spread; Enter confirma, Esc cancela'],
                ['Arrastar', 'da bandeja para frame (substitui), área livre (adiciona) ou timeline (novo spread)'],
                ['Layout ▾', 'espaçamento e margem globais: re-resolve todos os spreads mantendo a árvore'],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-neutral-900/60 p-3">
                  <div className="font-mono text-amber-300">{k}</div>
                  <div className="mt-1">{v}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
