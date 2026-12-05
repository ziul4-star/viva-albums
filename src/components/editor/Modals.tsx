'use client';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { StoreApi } from 'zustand';
import { SpreadView } from '@/components/SpreadView';
import { useEd, useEditorStore, type EditorState } from '@/lib/album/store';
import { autoBuild, type AutoBuildResult } from '@/lib/album/autobuild';
import { autoCover, reresolveCover } from '@/lib/album/ops';
import { exportSizes, geometryFor, slugAlbum, totalPages } from '@/lib/album/geometry';
import { blockingIssues, buildManifest, validateProject, type ManifestFile } from '@/lib/album/validate';
import {
  buildExportReadme,
  buildZipArchive,
  checkMissingProjectImages,
  renderManifestFileToJpeg,
  resolveExportCanvasDimensions,
  type ExportResolutionMode,
} from '@/lib/album/export';
import { relinkProjectFiles } from '@/components/editor/Tray';
import type { ImageAsset, ProofSessionView } from '@/lib/album/types';

function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-neutral-700 bg-neutral-900 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-neutral-800 px-5 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded px-2 py-1 text-neutral-400 hover:bg-neutral-800 hover:text-white">
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex items-center justify-end gap-2 border-t border-neutral-800 px-5 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

const btn = 'rounded-md px-3 py-1.5 text-sm font-semibold disabled:opacity-40';

// ------------------------------------------------------------------ Auto Build (Fluxo C)

export function AutoBuildModal({ onClose }: { onClose: () => void }) {
  const project = useEd((s) => s.project);
  const store = useEditorStore();
  const spec = project.albumSpec;
  const step = Math.max(2, spec.pages.step);
  const clampPages = (p: number) => Math.min(spec.pages.max, Math.max(spec.pages.min, Math.round(p / step) * step));
  const [pages, setPages] = useState(() => clampPages(project.spreads.length ? project.spreads.length * 2 : Math.min(24, spec.pages.max)));
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [minRating, setMinRating] = useState(4);
  const [density, setDensity] = useState(3.5);
  const [result, setResult] = useState<AutoBuildResult | null>(null);
  const [running, setRunning] = useState(false);
  const [ms, setMs] = useState(0);
  const locked = project.spreads.filter((s) => s.layout.locked).length;

  const run = () => {
    setRunning(true);
    setTimeout(() => {
      const t0 = performance.now();
      const r = autoBuild(project, { targetSpreads: pages / 2, onlyFavorites: onlyFavs, minRating, density });
      setMs(Math.round(performance.now() - t0));
      setResult(r);
      setRunning(false);
    }, 30);
  };

  const apply = () => {
    if (!result) return;
    const spreads = result.spreads;
    const st = store.getState();
    st.commit('Auto Build', (d) => {
      d.spreads = spreads;
      if (d.cover.frames.length === 0) autoCover(d);
      else reresolveCover(d);
    });
    st.setCurrent(0);
    st.toast(`Auto Build aplicado: ${spreads.length} spreads (${spreads.length * 2} páginas).`, 'ok');
    onClose();
  };

  return (
    <Modal
      title="✦ Auto Build — montar o álbum a partir do ensaio"
      onClose={onClose}
      footer={
        <>
          {result ? <span className="mr-auto text-xs text-neutral-400">Aplicar substitui os spreads não travados (1 passo de desfazer).</span> : null}
          <button className={`${btn} bg-neutral-700 hover:bg-neutral-600`} onClick={onClose}>
            {result ? 'Descartar' : 'Cancelar'}
          </button>
          <button className={`${btn} bg-violet-600 text-white hover:bg-violet-500`} onClick={run} disabled={running}>
            {running ? 'Gerando…' : result ? 'Gerar de novo' : 'Gerar prévia'}
          </button>
          {result ? (
            <button className={`${btn} bg-amber-500 text-neutral-950 hover:bg-amber-400`} onClick={apply}>
              Aplicar
            </button>
          ) : null}
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-3">
        <label className="text-sm">
          <div className="mb-1 flex justify-between text-neutral-300">
            <span>Páginas</span>
            <b className="tabular-nums text-white">
              {pages} ({pages / 2} spreads)
            </b>
          </div>
          <input type="range" className="w-full accent-violet-500" min={spec.pages.min} max={spec.pages.max} step={step} value={pages} onChange={(e) => setPages(Number(e.target.value))} />
          <div className="mt-1 text-[11px] text-neutral-500">
            Perfil: {spec.pages.min}–{spec.pages.max}, múltiplos de {spec.pages.step}
            {locked ? ` · ${locked} spread(s) travado(s) mantidos` : ''}
          </div>
        </label>
        <label className="text-sm">
          <div className="mb-1 flex justify-between text-neutral-300">
            <span>Densidade (fotos por spread)</span>
            <b className="tabular-nums text-white">{density.toFixed(1)}</b>
          </div>
          <input type="range" className="w-full accent-violet-500" min={1.5} max={6} step={0.5} value={density} onChange={(e) => setDensity(Number(e.target.value))} />
          <div className="mt-1 flex justify-between text-[11px] text-neutral-500">
            <span>pouco</span>
            <span>muito</span>
          </div>
        </label>
        <div className="text-sm text-neutral-300">
          <label className="flex items-center gap-2">
            <input type="checkbox" className="accent-violet-500" checked={onlyFavs} onChange={(e) => setOnlyFavs(e.target.checked)} />
            Só favoritas ou rating ≥
            <select value={minRating} onChange={(e) => setMinRating(Number(e.target.value))} className="rounded bg-neutral-800 px-1">
              {[1, 2, 3, 4, 5].map((r) => (
                <option key={r} value={r}>
                  {r}★
                </option>
              ))}
            </select>
          </label>
          <p className="mt-2 text-[11px] leading-snug text-neutral-500">
            Pipeline (§4.1 v2): momentos por intervalo de tempo → seleção por capacidade → heroes (≤ 25%) → alocação exata com limites → candidatos (§4.2) → score (§4.3).
          </p>
        </div>
      </div>

      {result ? (
        <>
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-1 rounded-lg bg-neutral-800/60 px-4 py-2 text-xs text-neutral-300">
            <span>{result.report.pool} fotos no pool</span>
            <span>{result.report.moments} momentos</span>
            <span>{result.report.selected} selecionadas</span>
            <span>{result.report.heroes} heroes</span>
            <span>{result.report.newSpreads} spreads novos</span>
            {result.report.lockedKept ? <span>{result.report.lockedKept} travados</span> : null}
            <span className="text-neutral-500">{ms} ms</span>
          </div>
          {result.report.warnings.map((w) => (
            <div key={w} className="mt-2 rounded bg-amber-900/40 px-3 py-1.5 text-xs text-amber-200">
              {w}
            </div>
          ))}
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
            {result.spreads.map((s, i) => (
              <div key={s.id}>
                <SpreadView spread={s} geometry={geometryFor(project, s)} images={project.images} background={project.settings.background.color} level={0} className="shadow" />
                <div className="mt-1 text-[11px] text-neutral-500">
                  Spread {i + 1} · {s.frames.length} foto(s){s.layout.locked ? ' · 🔒' : ''}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </Modal>
  );
}

// ------------------------------------------------------------------ Export (Fluxo D)

function download(name: string, data: string | Blob | Uint8Array, mime = 'application/json') {
  let blob: Blob;
  if (data instanceof Blob) {
    blob = data;
  } else if (typeof data === 'string') {
    blob = new Blob([data], { type: mime });
  } else {
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    blob = new Blob([copy.buffer], { type: mime });
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function ExportModal({ onClose }: { onClose: () => void }) {
  const project = useEd((s) => s.project);
  const store = useEditorStore();
  const [resMode, setResMode] = useState<ExportResolutionMode>('print');
  const [hashes, setHashes] = useState<Record<string, string>>({});
  const [missingAssets, setMissingAssets] = useState<ImageAsset[]>([]);
  const [relinkBusy, setRelinkBusy] = useState<{ done: number; total: number } | null>(null);
  const relinkInputRef = useRef<HTMLInputElement>(null);
  const [exportState, setExportState] = useState<{
    active: boolean;
    current: number;
    total: number;
    label: string;
    error: string | null;
    doneMsg: string | null;
  }>({ active: false, current: 0, total: 0, label: '', error: null, doneMsg: null });
  const abortRef = useRef(false);

  const hasUploadedPhotos = useMemo(
    () => Object.values(project.images).some((img) => img.source.kind === 'upload'),
    [project.images],
  );

  useEffect(() => {
    let cancelled = false;
    void checkMissingProjectImages(project).then((missing) => {
      if (!cancelled) setMissingAssets(missing);
    });
    return () => {
      cancelled = true;
    };
  }, [project]);

  const handleRelinkFiles = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setRelinkBusy({ done: 0, total: files.length });
    const allAssets = Object.values(project.images);
    const count = await relinkProjectFiles(files, allAssets, (done, total) => setRelinkBusy({ done, total }));
    setRelinkBusy(null);
    const stillMissing = await checkMissingProjectImages(project);
    setMissingAssets(stillMissing);
    setExportState((prev) => ({
      ...prev,
      error: null,
      doneMsg: `${count} foto(s) religada(s) em alta resolução.${stillMissing.length ? ` Restam ${stillMissing.length} ausente(s).` : ' Todas as imagens estão prontas para exportar!'}`,
    }));
  };

  const issues = useMemo(() => validateProject(project), [project]);
  const overrides = project.exportOverrides ?? [];
  const blocking = blockingIssues(issues, overrides);
  const baseManifest = useMemo(() => buildManifest(project, issues), [project, issues]);
  const manifest = useMemo(
    () => ({
      ...baseManifest,
      files: baseManifest.files.map((f) => ({
        ...f,
        px: resolveExportCanvasDimensions(f.px, resMode),
        ...(hashes[f.name] ? { sha256: hashes[f.name] } : {}),
      })),
    }),
    [baseManifest, resMode, hashes],
  );
  const sizes = exportSizes(project);
  const spec = project.albumSpec;
  const counts = { error: issues.filter((i) => i.severity === 'error').length, warning: issues.filter((i) => i.severity === 'warning').length };

  const goto = (spreadId?: string, frameId?: string) => {
    if (!spreadId) return;
    const idx = spreadId === project.cover.id ? -1 : project.spreads.findIndex((s) => s.id === spreadId);
    const st = store.getState();
    st.setCurrent(idx);
    st.set({ selectedFrameId: frameId ?? null });
    onClose();
  };

  const handleDownloadSingleJpeg = async (file: ManifestFile) => {
    if (exportState.active || blocking.length > 0) return;
    abortRef.current = false;
    setExportState({ active: true, current: 1, total: 1, label: `Renderizando ${file.name}…`, error: null, doneMsg: null });
    try {
      const baseFile = baseManifest.files.find((x) => x.name === file.name) ?? file;
      const rendered = await renderManifestFileToJpeg(project, baseFile, resMode);
      setHashes((prev) => ({ ...prev, [file.name]: rendered.sha256 }));
      download(rendered.name, rendered.blob, 'image/jpeg');
      setExportState({
        active: false,
        current: 1,
        total: 1,
        label: '',
        error: null,
        doneMsg: `${rendered.name} (${rendered.px[0]}×${rendered.px[1]} px) exportado com sucesso.`,
      });
    } catch (e) {
      setExportState({
        active: false,
        current: 0,
        total: 0,
        label: '',
        error: e instanceof Error ? e.message : 'Falha ao renderizar JPEG.',
        doneMsg: null,
      });
    }
  };

  const handleExportZip = async () => {
    if (exportState.active || blocking.length > 0) return;
    abortRef.current = false;
    const total = baseManifest.files.length;
    setExportState({ active: true, current: 0, total, label: 'Iniciando renderização do álbum…', error: null, doneMsg: null });

    try {
      const zipEntries: { name: string; data: Uint8Array }[] = [];
      const nextHashes: Record<string, string> = { ...hashes };
      const updatedFiles: ManifestFile[] = [];

      for (let i = 0; i < baseManifest.files.length; i++) {
        if (abortRef.current) {
          setExportState({ active: false, current: 0, total: 0, label: '', error: 'Exportação cancelada pelo usuário.', doneMsg: null });
          return;
        }
        const f = baseManifest.files[i];
        setExportState({
          active: true,
          current: i + 1,
          total,
          label: `Renderizando ${i + 1}/${total} — ${f.name}…`,
          error: null,
          doneMsg: null,
        });
        // Yield to UI frame so progress bar updates smoothly
        await new Promise((r) => setTimeout(r, 16));
        const rendered = await renderManifestFileToJpeg(project, f, resMode);
        nextHashes[f.name] = rendered.sha256;
        zipEntries.push({ name: f.name, data: rendered.bytes });
        updatedFiles.push({ ...f, px: rendered.px, sha256: rendered.sha256 });
      }

      setHashes(nextHashes);
      const finalManifest = {
        ...baseManifest,
        generatedAt: new Date().toISOString(),
        files: updatedFiles,
      };
      const encoder = new TextEncoder();
      zipEntries.push({
        name: 'manifest.json',
        data: encoder.encode(JSON.stringify(finalManifest, null, 2)),
      });
      zipEntries.push({
        name: 'README.txt',
        data: encoder.encode(buildExportReadme(project, finalManifest, resMode)),
      });

      const zipBytes = buildZipArchive(zipEntries);
      const zipName = `${slugAlbum(project.name)}_export.zip`;
      download(zipName, zipBytes, 'application/zip');

      setExportState({
        active: false,
        current: total,
        total,
        label: '',
        error: null,
        doneMsg: `Pacote ${zipName} (${total} JPEGs + manifest.json + README.txt) exportado com sucesso.`,
      });
      store.getState().toast(`Exportação concluída: ${total} JPEGs gerados.`, 'ok');
    } catch (e) {
      setExportState({
        active: false,
        current: 0,
        total: 0,
        label: '',
        error: e instanceof Error ? e.message : 'Falha na exportação do pacote.',
        doneMsg: null,
      });
    }
  };

  return (
    <Modal
      title="Export para o laboratório"
      onClose={() => {
        abortRef.current = true;
        onClose();
      }}
      footer={
        <>
          <span className="mr-auto text-xs text-neutral-400">
            Inclui extensão automática de sangria (§0.4), janela de recorte exata, SHA-256 e manifest.json (§12).
          </span>
          {exportState.active ? (
            <button
              className={`${btn} bg-red-700 text-white hover:bg-red-600`}
              onClick={() => {
                abortRef.current = true;
              }}
            >
              Cancelar render
            </button>
          ) : null}
          <button
            className={`${btn} bg-neutral-700 hover:bg-neutral-600`}
            disabled={exportState.active}
            onClick={() => download(`${slugAlbum(project.name)}.album.json`, JSON.stringify(project, null, 2))}
          >
            Baixar projeto (.album)
          </button>
          <button
            className={`${btn} bg-neutral-700 hover:bg-neutral-600`}
            disabled={blocking.length > 0 || exportState.active}
            title={blocking.length ? 'Resolva (ou reconheça) os erros bloqueantes' : ''}
            onClick={() => download('manifest.json', JSON.stringify(manifest, null, 2))}
          >
            Baixar manifest.json
          </button>
          <button
            className={`${btn} bg-amber-500 text-neutral-950 hover:bg-amber-400`}
            disabled={blocking.length > 0 || exportState.active}
            title={blocking.length ? 'Resolva (ou reconheça) os erros bloqueantes antes de exportar' : 'Renderiza todos os JPEGs + manifest.json + README.txt em um pacote ZIP'}
            onClick={() => void handleExportZip()}
          >
            {exportState.active ? `Exportando (${exportState.current}/${exportState.total})…` : 'Exportar JPEGs (.zip)'}
          </button>
        </>
      }
    >
      <input
        ref={relinkInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleRelinkFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {missingAssets.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/50 bg-amber-950/60 px-3.5 py-2.5 text-xs text-amber-100">
          <div>
            <div className="font-semibold text-amber-300">
              ⚠ {missingAssets.length} foto(s) deste álbum precisam ter seus arquivos originais religados
            </div>
            <div className="mt-0.5 text-[11px] text-amber-200/80">
              Selecione os arquivos originais ({missingAssets.slice(0, 2).map((a) => a.path).join(', ')}{missingAssets.length > 2 ? '…' : ''}) para restaurar as imagens em alta resolução antes de exportar.
            </div>
          </div>
          <button
            type="button"
            disabled={relinkBusy !== null || exportState.active}
            onClick={() => relinkInputRef.current?.click()}
            className="rounded-md bg-amber-500 px-3 py-1.5 font-semibold text-neutral-950 hover:bg-amber-400 disabled:opacity-40"
          >
            {relinkBusy ? `Religando ${relinkBusy.done}/${relinkBusy.total}…` : 'Religar arquivos das fotos…'}
          </button>
        </div>
      ) : hasUploadedPhotos ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-800/50 px-3 py-2 text-xs text-neutral-300">
          <span>Fotos importadas detectadas no álbum. Você pode religar os arquivos originais a qualquer momento para garantir resolução máxima (2048 px).</span>
          <button
            type="button"
            disabled={relinkBusy !== null || exportState.active}
            onClick={() => relinkInputRef.current?.click()}
            className="rounded bg-neutral-700 px-2.5 py-1 font-semibold text-white hover:bg-neutral-600 disabled:opacity-40"
          >
            {relinkBusy ? `Religando ${relinkBusy.done}/${relinkBusy.total}…` : 'Religar arquivos das fotos'}
          </button>
        </div>
      ) : null}
      {exportState.active ? (
        <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          <div className="mb-1.5 flex items-center justify-between font-semibold text-amber-200">
            <span>{exportState.label}</span>
            <span className="tabular-nums">
              {exportState.current}/{exportState.total}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded bg-neutral-800">
            <div
              className="h-full bg-amber-500 transition-all duration-150"
              style={{ width: `${exportState.total ? (exportState.current / exportState.total) * 100 : 0}%` }}
            />
          </div>
        </div>
      ) : null}
      {exportState.error ? <div className="mb-4 rounded-lg bg-red-900/50 px-3 py-2 text-xs text-red-200">{exportState.error}</div> : null}
      {exportState.doneMsg ? <div className="mb-4 rounded-lg bg-emerald-900/40 px-3 py-2 text-xs text-emerald-200">✓ {exportState.doneMsg}</div> : null}

      <div className="grid gap-4 md:grid-cols-[1fr_1.2fr]">
        <div className="space-y-3 text-sm">
          <div className="rounded-lg bg-neutral-800/60 p-3">
            <div className="font-semibold">{spec.productName}</div>
            <div className="text-xs text-neutral-400">
              {spec.labName} · {spec.region} · {spec.binding === 'layflat' ? 'lay-flat' : 'encadernação comum'}
            </div>
            {!spec.labApproved ? (
              <div className="mt-2 rounded bg-amber-900/50 px-2 py-1 text-[11px] text-amber-200">
                Perfil não validado pelo laboratório — valores ilustrativos [VERIFICAR]. Não enviar a um lab real.
              </div>
            ) : null}
          </div>

          <div className="rounded-lg bg-neutral-800/60 p-3 text-xs">
            <div className="mb-2 font-semibold text-neutral-300">Resolução de renderização JPEG</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={exportState.active}
                onClick={() => setResMode('print')}
                className={`rounded-md border px-2.5 py-2 text-left transition ${
                  resMode === 'print' ? 'border-amber-500 bg-amber-500/15 text-white' : 'border-neutral-700 bg-neutral-900/60 text-neutral-400 hover:border-neutral-500'
                }`}
              >
                <div className="font-semibold">Impressão Final ({spec.dpi} DPI)</div>
                <div className="mt-0.5 tabular-nums text-[11px] text-neutral-400">
                  {sizes.spread.px[0]}×{sizes.spread.px[1]} px
                </div>
              </button>
              <button
                type="button"
                disabled={exportState.active}
                onClick={() => setResMode('hd')}
                className={`rounded-md border px-2.5 py-2 text-left transition ${
                  resMode === 'hd' ? 'border-amber-500 bg-amber-500/15 text-white' : 'border-neutral-700 bg-neutral-900/60 text-neutral-400 hover:border-neutral-500'
                }`}
              >
                <div className="font-semibold">Alta Definição (2560 px)</div>
                <div className="mt-0.5 tabular-nums text-[11px] text-neutral-400">
                  {resolveExportCanvasDimensions(sizes.spread.px, 'hd')[0]}×{resolveExportCanvasDimensions(sizes.spread.px, 'hd')[1]} px · rápido
                </div>
              </button>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg bg-neutral-800/60 p-3 text-xs">
            <dt className="text-neutral-400">Páginas</dt>
            <dd>
              {totalPages(project)} ({project.spreads.length} spreads)
            </dd>
            <dt className="text-neutral-400">Spread (com sangria)</dt>
            <dd className="tabular-nums">
              {sizes.spread.px[0]}×{sizes.spread.px[1]} px · {sizes.spread.mm[0]}×{sizes.spread.mm[1]} mm
            </dd>
            {sizes.cover ? (
              <>
                <dt className="text-neutral-400">Capa (com wrap)</dt>
                <dd className="tabular-nums">
                  {sizes.cover.px[0]}×{sizes.cover.px[1]} px · lombada {sizes.cover.spineMM} mm
                </dd>
              </>
            ) : null}
            <dt className="text-neutral-400">Saída</dt>
            <dd>
              {spec.export.format.toUpperCase()} (q{spec.export.jpegQuality ?? 95}) · {spec.dpi} DPI · {spec.export.iccProfile} ·{' '}
              {spec.export.layout === 'spread' ? 'por spread' : 'por página'}
            </dd>
            <dt className="text-neutral-400">Sangria / safe zone</dt>
            <dd>
              {spec.bleedMM} mm / {spec.safeZoneMM} mm
            </dd>
          </dl>
          <div className="rounded-lg bg-neutral-800/60 p-3">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-neutral-300">
              <span>Arquivos ({manifest.files.length})</span>
              <span className="font-normal text-neutral-400">Clique em JPG para baixar individualmente</span>
            </div>
            <div className="max-h-52 space-y-1 overflow-auto font-mono text-[11px] text-neutral-300">
              {manifest.files.map((f) => (
                <div key={f.name} className="flex items-center justify-between gap-2 rounded bg-neutral-900/50 px-2 py-1">
                  <span className="min-w-0 flex-1 truncate" title={f.sha256 ? `${f.name} · SHA-256: ${f.sha256}` : f.name}>
                    {f.name}
                  </span>
                  <span className="shrink-0 tabular-nums text-neutral-500">
                    {f.px[0]}×{f.px[1]}
                  </span>
                  <button
                    type="button"
                    disabled={blocking.length > 0 || exportState.active}
                    onClick={() => void handleDownloadSingleJpeg(f)}
                    className="shrink-0 rounded bg-neutral-700 px-2 py-0.5 font-sans text-[10px] font-semibold text-amber-300 hover:bg-neutral-600 disabled:opacity-40"
                    title={blocking.length > 0 ? 'Resolva os erros bloqueantes primeiro' : `Renderizar e baixar ${f.name}`}
                  >
                    Baixar JPG
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div>
          <div className="mb-2 flex items-center gap-3 text-sm">
            <span className="font-semibold">Validação</span>
            <span className="text-red-400">{counts.error} erro(s)</span>
            <span className="text-amber-300">{counts.warning} aviso(s)</span>
            {blocking.length === 0 ? <span className="text-emerald-400">✓ pronto para exportar</span> : <span className="text-red-300">{blocking.length} bloqueante(s)</span>}
          </div>
          <ul className="max-h-[46vh] space-y-1.5 overflow-auto pr-1">
            {issues.length === 0 ? <li className="text-sm text-neutral-400">Nenhum problema encontrado.</li> : null}
            {issues.map((i) => (
              <li
                key={i.id}
                className={`rounded border-l-4 bg-neutral-800/60 px-3 py-2 text-xs ${
                  i.severity === 'error' ? 'border-red-500' : i.severity === 'warning' ? 'border-amber-400' : 'border-neutral-500'
                }`}
              >
                <div className="flex items-start gap-2">
                  <span className="font-mono text-[10px] text-neutral-500">{i.code}</span>
                  <span className="flex-1 text-neutral-200">{i.message}</span>
                  {i.spreadId ? (
                    <button onClick={() => goto(i.spreadId, i.frameId)} className="shrink-0 rounded bg-neutral-700 px-1.5 py-0.5 hover:bg-neutral-600">
                      ir
                    </button>
                  ) : null}
                </div>
                {i.suggestedFix ? <div className="mt-1 text-neutral-400">↳ {i.suggestedFix}</div> : null}
                {i.overridable ? (
                  <label className="mt-1 flex items-center gap-1.5 text-neutral-300">
                    <input
                      type="checkbox"
                      className="accent-amber-500"
                      checked={overrides.includes(i.id)}
                      onChange={() =>
                        store.getState().commit('Reconhecer erro de export', (d) => {
                          const set = new Set(d.exportOverrides ?? []);
                          if (set.has(i.id)) set.delete(i.id);
                          else set.add(i.id);
                          d.exportOverrides = Array.from(set);
                        })
                      }
                    />
                    Reconheço e quero exportar assim (fica registrado em manifest.overrides)
                  </label>
                ) : null}
              </li>
            ))}
          </ul>
          <details className="mt-3">
            <summary className="cursor-pointer text-xs text-neutral-400">manifest.json (prévia)</summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded bg-black/50 p-3 text-[11px] text-neutral-300">{JSON.stringify(manifest, null, 2)}</pre>
          </details>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Publish (Fluxo G, §6)

async function flush(store: StoreApi<EditorState>) {
  const st = store.getState();
  const doc = st.transientBefore ?? st.project;
  const res = await fetch(`/api/projects/${doc.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc }) });
  if (res.ok && store.getState().version === st.version) store.setState({ saveState: 'saved' });
  return res.ok;
}

const STATUS_PT: Record<string, string> = {
  draft: 'rascunho',
  in_review: 'em revisão',
  changes_requested: 'alterações pedidas',
  approved: 'aprovado',
  archived: 'arquivado',
  pending: 'pendente',
};

export function PublishModal({ onClose }: { onClose: () => void }) {
  const project = useEd((s) => s.project);
  const proof = useEd((s) => s.proof);
  const store = useEditorStore();
  const storageKey = `lamina-proof-link-${project.id}`;
  const [link, setLink] = useState<string | null>(() => (typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch(`/api/projects/${project.id}/proofing`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { session: ProofSessionView | null } | null) => j && store.setState({ proof: j.session }))
      .catch(() => undefined);
  }, [project.id, store]);

  const publish = async (rotate: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      if (!(await flush(store))) throw new Error('save');
      const r = await fetch(`/api/projects/${project.id}/proofing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'publish', rotate }),
      });
      const j = (await r.json()) as { session: ProofSessionView; token: string | null; changed: number; error?: string };
      if (!r.ok) throw new Error(j.error);
      store.setState({ proof: j.session });
      if (j.token) {
        const url = `${window.location.origin}/proof/${j.token}`;
        window.localStorage.setItem(storageKey, url);
        setLink(url);
      }
      setMsg(j.changed ? `${j.changed} spread(s) publicados com nova versão.` : 'Nada mudou desde a última publicação (nenhuma versão nova).');
    } catch {
      setMsg('Falha ao publicar. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  const resolve = async (commentId: string, resolved: boolean) => {
    const r = await fetch(`/api/projects/${project.id}/proofing`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'resolve', commentId, resolved }),
    });
    if (r.ok) store.setState({ proof: ((await r.json()) as { session: ProofSessionView }).session });
  };

  const gotoSpread = (spreadId: string) => {
    const idx = spreadId === project.cover.id ? -1 : project.spreads.findIndex((s) => s.id === spreadId);
    if (idx < -1) return;
    store.getState().setCurrent(idx);
    onClose();
  };

  return (
    <Modal
      title="Cloud proofing — revisão com o cliente"
      onClose={onClose}
      footer={
        <>
          {proof ? (
            <button className={`${btn} mr-auto bg-neutral-700 hover:bg-neutral-600`} disabled={busy} onClick={() => void publish(true)} title="O link antigo deixa de funcionar">
              Gerar novo link (revoga o anterior)
            </button>
          ) : null}
          <button className={`${btn} bg-neutral-700 hover:bg-neutral-600`} onClick={onClose}>
            Fechar
          </button>
          <button className={`${btn} bg-sky-600 text-white hover:bg-sky-500`} disabled={busy} onClick={() => void publish(false)}>
            {busy ? 'Publicando…' : proof ? 'Republicar alterações' : 'Publicar'}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-xs leading-relaxed text-neutral-400">
          Versões nascem na publicação: só spreads com <code>contentHash</code> diferente ganham versão nova. Comentários sobre versões anteriores ficam marcados como
          “stale” (derivado, não armazenado). O servidor guarda apenas o SHA-256 do token; o link fica salvo só neste navegador. Rostos, nomes de arquivo e EXIF não são
          enviados (§6.5).
        </p>
        {msg ? <div className="rounded bg-neutral-800 px-3 py-2 text-xs">{msg}</div> : null}
        {link ? (
          <div className="rounded-lg bg-neutral-800/60 p-3">
            <div className="mb-1 text-xs text-neutral-400">Link do cliente (sem login)</div>
            <div className="flex flex-wrap gap-2">
              <input readOnly value={link} className="min-w-0 flex-1 rounded bg-black/40 px-2 py-1 font-mono text-xs" onFocus={(e) => e.target.select()} />
              <button
                className={`${btn} bg-neutral-700 hover:bg-neutral-600`}
                onClick={() => {
                  void navigator.clipboard?.writeText(link);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? 'Copiado!' : 'Copiar'}
              </button>
              <a className={`${btn} bg-neutral-700 hover:bg-neutral-600`} href={link} target="_blank" rel="noreferrer">
                Abrir
              </a>
              <a
                className={`${btn} bg-emerald-600 text-white hover:bg-emerald-500`}
                target="_blank"
                rel="noreferrer"
                href={`https://wa.me/?text=${encodeURIComponent(`Seu álbum "${project.name}" está pronto para revisão: ${link}`)}`}
              >
                WhatsApp
              </a>
            </div>
          </div>
        ) : proof ? (
          <div className="rounded bg-neutral-800 px-3 py-2 text-xs text-neutral-300">Sessão existente, mas o link não está salvo neste navegador. Gere um novo link (revoga o anterior).</div>
        ) : null}

        {proof ? (
          <>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="rounded-full bg-sky-900 px-2 py-0.5 font-semibold text-sky-200">{STATUS_PT[proof.status] ?? proof.status}</span>
              <span className="text-neutral-400">versão publicada {proof.publishedVersion}</span>
              <span className="text-neutral-400">
                {proof.snapshot.spreads.filter((s) => s.status === 'approved').length}/{proof.snapshot.spreads.length} aprovados
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {proof.snapshot.spreads.map((s) => (
                <button
                  key={s.spreadId}
                  onClick={() => gotoSpread(s.spreadId)}
                  className={`rounded px-2 py-1 text-[11px] ${
                    s.status === 'approved' ? 'bg-emerald-900 text-emerald-200' : s.status === 'changes_requested' ? 'bg-red-900 text-red-200' : 'bg-neutral-800 text-neutral-300'
                  }`}
                >
                  {s.label} · v{s.version}
                </button>
              ))}
            </div>
            <div>
              <div className="mb-2 text-xs font-semibold text-neutral-300">Comentários ({proof.comments.length})</div>
              {proof.comments.length === 0 ? <div className="text-xs text-neutral-500">Nenhum comentário ainda.</div> : null}
              <ul className="space-y-1.5">
                {proof.comments.map((c) => {
                  const label = proof.snapshot.spreads.find((s) => s.spreadId === c.spreadId)?.label ?? 'spread removido';
                  return (
                    <li key={c.id} className={`rounded bg-neutral-800/60 px-3 py-2 text-xs ${c.resolved ? 'opacity-50' : ''}`}>
                      <div className="flex items-center gap-2">
                        <button className="font-semibold text-sky-300 hover:underline" onClick={() => gotoSpread(c.spreadId)}>
                          {label}
                        </button>
                        <span className="text-neutral-400">{c.authorName}</span>
                        <span className={`rounded px-1 text-[10px] ${c.type === 'change_request' ? 'bg-red-900/60 text-red-200' : 'bg-neutral-700'}`}>
                          {c.type === 'change_request' ? 'alteração' : c.type === 'question' ? 'dúvida' : 'aprovação'}
                        </span>
                        {c.stale ? <span className="rounded bg-neutral-700 px-1 text-[10px] text-neutral-300">versão anterior</span> : null}
                        <label className="ml-auto flex items-center gap-1 text-neutral-400">
                          <input type="checkbox" checked={c.resolved} onChange={(e) => void resolve(c.id, e.target.checked)} className="accent-sky-500" />
                          resolvido
                        </label>
                      </div>
                      <div className="mt-1 text-neutral-200">{c.text}</div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </>
        ) : (
          <div className="text-xs text-neutral-500">Ainda não publicado.</div>
        )}
      </div>
    </Modal>
  );
}
