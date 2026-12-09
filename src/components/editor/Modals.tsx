import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileImage,
  FolderOpen,
  Gauge,
  HardDrive,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { SpreadView } from '@/components/SpreadView';
import { useEd, useEditorStore } from '@/lib/album/store';
import type { AutoBuildMode, AutoBuildResult, AutoBuildSort } from '@/lib/album/autobuild';
import { runAutoBuildAsync } from '@/lib/album/workerClient';
import { exportSizes, geometryFor, totalPages } from '@/lib/album/geometry';
import { blockingIssues, buildManifest, validateProject } from '@/lib/album/validate';
import type { ExportFormat } from '@/lib/album/types';
import { getDesktop } from '@/lib/electronApi';
import { usePrefs } from '@/lib/prefsStore';

function Modal({
  title,
  subtitle,
  icon,
  onClose,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div
      className="animate-studio-fade fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-studio-modal flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#17191f] text-neutral-100 shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#1a1d24] px-6 py-4">
          <div className="flex items-center gap-3">
            {icon ? (
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                {icon}
              </div>
            ) : null}
            <div>
              <h2 className="text-sm font-bold text-white">{title}</h2>
              {subtitle ? <p className="text-[11px] text-neutral-400">{subtitle}</p> : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-400 transition hover:bg-white/[0.08] hover:text-white"
            title="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#14161b] px-6 py-3.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

const btn = 'rounded-lg px-4 py-2 text-xs font-semibold transition disabled:opacity-40';

// ------------------------------------------------------------------ Auto Build Modal

export function AutoBuildModal({ onClose }: { onClose: () => void }) {
  const project = useEd((s) => s.project);
  const store = useEditorStore();
  const spec = project.albumSpec;

  const [mode, setMode] = useState<AutoBuildMode>('preset_default');
  const [sortBy, setSortBy] = useState<AutoBuildSort>('name');
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [minRating, setMinRating] = useState(0);
  const [result, setResult] = useState<AutoBuildResult | null>(null);
  const [running, setRunning] = useState(false);
  const [ms, setMs] = useState(0);

  const g = useMemo(() => geometryFor(project), [project]);
  const locked = project.spreads.filter((s) => s.layout.locked).length;

  const effectiveRule =
    spec.autoBuildRule ?? (spec.id === 'preset_30x30' ? 'alternating_1_2' : 'two_per_spread');
  const defaultRuleLabel =
    effectiveRule === 'alternating_1_2'
      ? `Ciclo ${spec.id === 'preset_30x30' ? '30×30' : spec.name}: 1 em cada página → 2 de um lado + 1 do outro (sobra 1 vira panorâmica)`
      : effectiveRule === 'one_per_spread'
        ? `Padrão ${spec.name}: 1 foto panorâmica por lâmina inteira`
        : `Padrão ${spec.name}: 1 foto em cada página (2 por lâmina) · se sobrar 1, vira panorâmica`;

  const run = async () => {
    setRunning(true);
    const t0 = performance.now();
    try {
      const r = await runAutoBuildAsync(project, { mode, onlyFavorites: onlyFavs, minRating, sortBy });
      setMs(Math.round(performance.now() - t0));
      setResult(r);
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = () => {
    if (!result) return;
    const spreads = result.spreads;
    const st = store.getState();
    st.commit('Montar álbum automaticamente', (d) => {
      d.spreads = spreads;
    });
    st.setCurrent(0);
    st.toast(`Álbum montado: ${spreads.length} lâminas (${spreads.length * 2} páginas).`, 'ok');
    onClose();
  };

  return (
    <Modal
      title={`Montar Álbum Automaticamente — Tamanho ${spec.name}`}
      subtitle="Distribui as fotografias em sequência por nome do arquivo com enquadramento inteligente"
      icon={<Wand2 className="h-4 w-4" />}
      onClose={onClose}
      footer={
        <>
          {locked ? (
            <span className="mr-auto text-xs text-sky-300">
              {locked} lâmina(s) travada(s) serão mantidas intactas.
            </span>
          ) : (
            <span className="mr-auto text-xs text-neutral-400">
              Aplicar gera 1 passo único de desfazer (Ctrl+Z).
            </span>
          )}
          <button
            type="button"
            className={`${btn} border border-white/10 bg-[#1e2129] text-neutral-200 hover:bg-[#262a34] hover:text-white`}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            type="button"
            className={`${btn} border border-violet-500/30 bg-violet-600/90 text-white hover:bg-violet-500`}
            onClick={() => void run()}
            disabled={running}
          >
            {running ? 'Calculando…' : 'Recalcular Prévia'}
          </button>
          <button
            type="button"
            className={`${btn} bg-amber-500 font-bold text-neutral-950 shadow-[0_2px_12px_rgba(245,158,11,0.28)] hover:bg-amber-400`}
            onClick={apply}
            disabled={!result || running}
          >
            Aplicar ({result?.spreads.length ?? 0} lâminas)
          </button>
        </>
      }
    >
      <div className="grid gap-4 rounded-xl border border-white/[0.08] bg-[#1e2129] p-4 md:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-neutral-200">Regra de Distribuição</label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as AutoBuildMode)}
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#13151a] px-3 py-2 text-xs text-white outline-none transition focus:border-amber-500"
          >
            <option value="preset_default">{defaultRuleLabel}</option>
            <option value="two_per_spread">1 foto em cada página (2 por lâmina + sobra panorâmica)</option>
            <option value="one_per_spread">1 foto panorâmica por lâmina inteira</option>
          </select>
          <p className="mt-2 text-[11px] leading-relaxed text-neutral-400">{defaultRuleLabel}</p>
        </div>

        <div className="flex flex-col justify-center gap-3 rounded-lg border border-white/[0.06] bg-[#15171d] px-4 py-3 text-xs text-neutral-200">
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-amber-500"
              checked={onlyFavs}
              onChange={(e) => setOnlyFavs(e.target.checked)}
            />
            <span>Usar somente fotos favoritas (♥)</span>
          </label>
          <label className="flex items-center justify-between gap-3">
            <span className="text-neutral-300">Ordem das fotos:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as AutoBuildSort)}
              className="rounded-lg border border-white/10 bg-[#1e2129] px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-500"
            >
              <option value="name">Nome do arquivo (A–Z)</option>
              <option value="date">Data da captura</option>
            </select>
          </label>
          <label className="flex items-center justify-between gap-3">
            <span className="text-neutral-300">Classificação mínima:</span>
            <select
              value={minRating}
              onChange={(e) => setMinRating(Number(e.target.value))}
              className="rounded-lg border border-white/10 bg-[#1e2129] px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-500"
            >
              <option value={0}>Todas as fotos</option>
              {[1, 2, 3, 4, 5].map((r) => (
                <option key={r} value={r}>
                  ★ ≥ {r}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {result ? (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-white/[0.07] bg-[#13151a] px-4 py-2.5 text-xs text-neutral-300">
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <strong className="text-white">{result.report.pool}</strong> fotos selecionadas
            </span>
            <span className="text-neutral-600">·</span>
            <span>
              <strong className="text-white">{result.report.newSpreads}</strong> lâminas novas ({result.report.newSpreads * 2}{' '}
              páginas)
            </span>
            <span className="text-neutral-600">·</span>
            <span>
              <strong className="text-white">{result.report.panoramics}</strong> panorâmica(s)
            </span>
            <span className="ml-auto font-mono text-[11px] text-neutral-500">{ms} ms</span>
          </div>

          {result.report.warnings.map((w) => (
            <div
              key={w}
              className="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-950/40 px-3.5 py-2 text-xs text-amber-200"
            >
              {w}
            </div>
          ))}

          <div className="mt-4 grid grid-cols-2 gap-3.5 lg:grid-cols-3">
            {result.spreads.map((s, i) => (
              <div
                key={s.id}
                className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-2.5 transition hover:border-white/20"
              >
                <div className="rounded-lg bg-[#111215] p-1.5">
                  <SpreadView
                    spread={s}
                    geometry={g}
                    images={project.images}
                    background={project.settings.background.color}
                    frameBorderMM={project.settings.frameBorderMM}
                    frameBorderColor={project.settings.frameBorderColor}
                    panoramicFullBleed={project.settings.panoramicFullBleed}
                    level={0}
                    className="shadow-md"
                  />
                </div>
                <div className="mt-2 flex items-center justify-between px-0.5 text-[11px] text-neutral-400">
                  <span className="font-medium text-neutral-200">
                    Lâmina {i + 1} <span className="text-neutral-500">(págs. {i * 2 + 1}–{i * 2 + 2})</span>
                  </span>
                  <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-neutral-300">
                    {s.frames.length} foto(s){s.frames.length === 1 ? ' · Panorâmica' : ''}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

// ------------------------------------------------------------------ Export Modal

const JPEG_PRESETS = [
  { quality: 80, label: '80% Prova Leve', desc: 'Arquivos leves para aprovação' },
  { quality: 92, label: '92% Impressão Lab', desc: 'Recomendado · equilíbrio ideal' },
  { quality: 100, label: '100% Máxima (4:4:4)', desc: 'Sem subamostragem de cor' },
] as const;

function formatMbPt(mb: number): string {
  return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1).replace('.', ',')} MB`;
}

function clampJpegQuality(q: number): number {
  if (!Number.isFinite(q)) return 92;
  return Math.min(100, Math.max(60, Math.round(q)));
}

export function ExportModal({ onClose }: { onClose: () => void }) {
  const project = useEd((s) => s.project);
  const store = useEditorStore();
  const spec = project.albumSpec;
  const sizes = exportSizes(project);

  const [format, setFormat] = useState<ExportFormat>('jpeg');
  const [jpegQuality, setJpegQuality] = useState<number>(() =>
    clampJpegQuality(
      usePrefs.getState().prefs?.defaultJpegQuality ?? project.albumSpec.export.jpegQuality ?? 92,
    ),
  );
  const [outDir, setOutDir] = useState<string>(() => usePrefs.getState().prefs?.lastExportDir ?? '');
  const [relinkBusy, setRelinkBusy] = useState(false);
  const [exportState, setExportState] = useState<{
    active: boolean;
    current: number;
    total: number;
    fileName: string;
    error: string | null;
    doneOutDir: string | null;
    doneCount: number;
  }>({ active: false, current: 0, total: 0, fileName: '', error: null, doneOutDir: null, doneCount: 0 });

  useEffect(() => {
    const hadPrefs = Boolean(usePrefs.getState().prefs);
    void usePrefs
      .getState()
      .loadPrefs()
      .then(() => {
        const loaded = usePrefs.getState().prefs;
        if (loaded?.lastExportDir) {
          setOutDir((prev) => prev || loaded.lastExportDir || '');
        }
        if (!hadPrefs && typeof loaded?.defaultJpegQuality === 'number') {
          setJpegQuality(clampJpegQuality(loaded.defaultJpegQuality));
        }
      });
  }, []);

  const issues = useMemo(() => validateProject(project), [project]);
  const overrides = project.exportOverrides ?? [];
  const blocking = blockingIssues(issues, overrides);
  const manifest = useMemo(
    () => buildManifest(project, issues, format, format === 'jpeg' ? jpegQuality : undefined),
    [project, issues, format, jpegQuality],
  );

  const missingAssets = useMemo(
    () => Object.values(project.images).filter((img) => img.status === 'missing'),
    [project.images],
  );

  const counts = {
    error: issues.filter((i) => i.severity === 'error').length,
    warning: issues.filter((i) => i.severity === 'warning').length,
  };

  // Estimativa aproximada de tamanho em MB por lâmina e total do álbum
  const sizeEstimate = useMemo(() => {
    const mp = (sizes.spread.px[0] * sizes.spread.px[1]) / 1_000_000;
    let perSpreadMB: number;
    if (format === 'tiff') {
      perSpreadMB = mp * 2.2;
    } else if (jpegQuality >= 96) {
      perSpreadMB = mp * (0.62 + 0.55 * ((jpegQuality - 96) / 4));
    } else {
      const t = Math.max(0, Math.min(1, (jpegQuality - 60) / 40));
      perSpreadMB = mp * (0.11 + 0.42 * Math.pow(t, 1.55));
    }
    const totalMB = perSpreadMB * Math.max(1, project.spreads.length);
    return { perSpreadMB, totalMB };
  }, [sizes.spread.px, format, jpegQuality, project.spreads.length]);

  const chromaLabel = jpegQuality >= 96 ? '4:4:4 sem perda de cor' : '4:2:0 otimizado';

  const gotoSpread = (spreadId?: string, frameId?: string) => {
    if (!spreadId) return;
    const idx = project.spreads.findIndex((s) => s.id === spreadId);
    if (idx < 0) return;
    store.getState().setCurrent(idx);
    store.getState().set({ selectedFrameId: frameId ?? null });
    onClose();
  };

  const handleRelinkFolder = async () => {
    setRelinkBusy(true);
    try {
      const assets = Object.values(project.images);
      const res = await getDesktop().relinkImagesFolder(assets);
      if (res.relinked.length > 0) {
        store.getState().commit('Religar fotos originais', (d) => {
          for (const updated of res.relinked) {
            if (d.images[updated.id]) d.images[updated.id] = updated;
          }
        });
        void getDesktop().watchProjectFiles(Object.values(store.getState().project.images));
      }
      store.getState().toast(
        `${res.relinked.length} arquivo(s) religado(s).${res.remainingMissing ? ` Restam ${res.remainingMissing} ausente(s).` : ''}`,
        res.remainingMissing ? 'warn' : 'ok',
      );
    } finally {
      setRelinkBusy(false);
    }
  };

  const handlePickFolder = async () => {
    const dir = await getDesktop().pickExportFolder();
    if (dir) setOutDir(dir);
  };

  const handleExport = async () => {
    if (exportState.active || blocking.length > 0) return;
    let targetDir = outDir;
    if (!targetDir) {
      const picked = await getDesktop().pickExportFolder();
      if (!picked) return;
      targetDir = picked;
      setOutDir(picked);
    }

    const desktop = getDesktop();
    setExportState({
      active: true,
      current: 0,
      total: project.spreads.length,
      fileName: 'Iniciando renderização nativa…',
      error: null,
      doneOutDir: null,
      doneCount: 0,
    });

    const unsub = desktop.onExportProgress((p) => {
      setExportState((prev) => ({
        ...prev,
        active: true,
        current: p.current,
        total: p.total,
        fileName: p.fileName,
      }));
    });

    try {
      const res = await desktop.exportAlbum({
        project,
        outDir: targetDir,
        format,
        jpegQuality: format === 'jpeg' ? jpegQuality : undefined,
        manifest,
      });
      if (res.ok && res.outDir) {
        setExportState({
          active: false,
          current: res.count ?? project.spreads.length,
          total: project.spreads.length,
          fileName: '',
          error: null,
          doneOutDir: res.outDir,
          doneCount: res.count ?? project.spreads.length,
        });
        store.getState().toast(`Exportação concluída (${res.count} arquivos a 300 DPI).`, 'ok');
      } else {
        setExportState({
          active: false,
          current: 0,
          total: 0,
          fileName: '',
          error: res.error ?? 'Falha ao exportar.',
          doneOutDir: null,
          doneCount: 0,
        });
      }
    } finally {
      unsub();
    }
  };

  return (
    <Modal
      title={`Exportar Álbum — Tamanho ${spec.name}`}
      subtitle="Renderização direta dos arquivos originais em 300 DPI · Perfil sRGB"
      icon={<FileImage className="h-4 w-4" />}
      onClose={() => {
        if (exportState.active) void getDesktop().cancelExport();
        onClose();
      }}
      footer={
        <>
          <span className="mr-auto text-[11px] text-neutral-400">
            {format === 'jpeg'
              ? `JPEG ${jpegQuality}% (${chromaLabel}) · 300 DPI · sRGB`
              : 'TIFF Sem Perdas (LZW) · 300 DPI · sRGB'}
          </span>
          {exportState.active ? (
            <button
              type="button"
              className={`${btn} bg-red-600 text-white hover:bg-red-500`}
              onClick={() => void getDesktop().cancelExport()}
            >
              Cancelar Exportação
            </button>
          ) : null}
          {exportState.doneOutDir ? (
            <button
              type="button"
              className={`${btn} bg-emerald-600 text-white hover:bg-emerald-500`}
              onClick={() => void getDesktop().openFolderInExplorer(exportState.doneOutDir!)}
            >
              Abrir Pasta Exportada
            </button>
          ) : null}
          <button
            type="button"
            className={`${btn} border border-white/10 bg-[#1e2129] text-neutral-200 hover:bg-[#262a34] hover:text-white`}
            onClick={onClose}
          >
            Fechar
          </button>
          <button
            type="button"
            className={`${btn} bg-amber-500 font-bold text-neutral-950 shadow-[0_2px_12px_rgba(245,158,11,0.28)] hover:bg-amber-400`}
            disabled={blocking.length > 0 || exportState.active}
            onClick={() => void handleExport()}
          >
            {exportState.active
              ? `Exportando (${exportState.current}/${exportState.total})…`
              : `Exportar ${project.spreads.length} Lâminas`}
          </button>
        </>
      }
    >
      {missingAssets.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-xs text-amber-100">
          <div>
            <div className="font-bold text-amber-300">
              {missingAssets.length} foto(s) original(is) não encontrada(s) no disco
            </div>
            <div className="mt-0.5 text-[11px] text-amber-200/80">
              Religue a pasta onde as fotos estão salvas antes de exportar.
            </div>
          </div>
          <button
            type="button"
            disabled={relinkBusy || exportState.active}
            onClick={() => void handleRelinkFolder()}
            className="rounded-lg bg-amber-500 px-3.5 py-1.5 font-bold text-neutral-950 transition hover:bg-amber-400 disabled:opacity-50"
          >
            {relinkBusy ? 'Procurando…' : 'Religar Pasta de Fotos…'}
          </button>
        </div>
      ) : null}

      {exportState.active ? (
        <div className="mb-4 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs">
          <div className="mb-2 flex items-center justify-between font-semibold text-amber-200">
            <span>Renderizando {exportState.fileName}…</span>
            <span className="font-mono tabular-nums">
              {exportState.current}/{exportState.total}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full bg-amber-500 transition-all duration-150"
              style={{ width: `${exportState.total ? (exportState.current / exportState.total) * 100 : 0}%` }}
            />
          </div>
        </div>
      ) : null}

      {exportState.error ? (
        <div className="mb-4 rounded-xl border border-red-500/30 bg-red-950/50 px-4 py-2.5 text-xs text-red-200">
          {exportState.error}
        </div>
      ) : null}

      {exportState.doneOutDir ? (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-950/40 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            {exportState.doneCount} lâminas exportadas para{' '}
            <span className="font-mono font-semibold text-emerald-100">{exportState.doneOutDir}</span>.
          </span>
        </div>
      ) : null}

      <div className="grid gap-5 md:grid-cols-[1.08fr_1fr]">
        {/* Coluna Esquerda: Especificações, Formato, Qualidade JPEG e Destino */}
        <div className="space-y-3.5 text-xs">
          {/* Resumo do Preset */}
          <div className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-white">Formato {spec.name}</span>
              <span className="rounded-md border border-emerald-500/25 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                300 DPI · Lâmina Inteira
              </span>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-neutral-400">Dimensões físicas:</dt>
              <dd className="text-right font-medium text-neutral-100">
                {String(sizes.spread.cm[0]).replace('.', ',')} × {String(sizes.spread.cm[1]).replace('.', ',')} cm
              </dd>
              <dt className="text-neutral-400">Resolução de saída:</dt>
              <dd className="text-right font-mono font-medium text-neutral-100">
                {sizes.spread.px[0]} × {sizes.spread.px[1]} px
              </dd>
              <dt className="text-neutral-400">Lâminas / Páginas:</dt>
              <dd className="text-right text-neutral-100">
                {project.spreads.length} lâminas ({totalPages(project)} páginas)
              </dd>
              <dt className="text-neutral-400">Refile / Zona de Segurança:</dt>
              <dd className="text-right text-neutral-300">0 cm / 0 cm</dd>
            </dl>
          </div>

          {/* Seletor de Formato + Controle de Qualidade JPEG */}
          <div className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-4">
            <div className="mb-2.5 font-semibold text-neutral-200">Formato de Saída</div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={exportState.active}
                onClick={() => setFormat('jpeg')}
                className={`rounded-lg border px-3 py-2.5 text-left transition ${
                  format === 'jpeg'
                    ? 'border-amber-500 bg-amber-500/12 text-white shadow-[0_0_0_1px_rgba(245,158,11,0.25)]'
                    : 'border-white/[0.08] bg-[#14161b] text-neutral-400 hover:border-white/20 hover:text-neutral-200'
                }`}
              >
                <div className="font-bold">JPEG</div>
                <div className="mt-0.5 text-[10px] text-neutral-400">Padrão laboratório · sRGB</div>
              </button>
              <button
                type="button"
                disabled={exportState.active}
                onClick={() => setFormat('tiff')}
                className={`rounded-lg border px-3 py-2.5 text-left transition ${
                  format === 'tiff'
                    ? 'border-amber-500 bg-amber-500/12 text-white shadow-[0_0_0_1px_rgba(245,158,11,0.25)]'
                    : 'border-white/[0.08] bg-[#14161b] text-neutral-400 hover:border-white/20 hover:text-neutral-200'
                }`}
              >
                <div className="font-bold">TIFF Sem Perdas (LZW)</div>
                <div className="mt-0.5 text-[10px] text-neutral-400">Compressão LZW · sRGB</div>
              </button>
            </div>

            {format === 'jpeg' ? (
              <div className="mt-3.5 rounded-lg border border-white/[0.07] bg-[#14161b] p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold text-neutral-200">
                    <Gauge className="h-3.5 w-3.5 text-amber-400" />
                    Qualidade JPEG
                  </span>
                  <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                    {jpegQuality}%
                  </span>
                </div>

                {/* 3 Botões Rápidos */}
                <div className="grid grid-cols-3 gap-1.5">
                  {JPEG_PRESETS.map((preset) => {
                    const active = jpegQuality === preset.quality;
                    return (
                      <button
                        key={preset.quality}
                        type="button"
                        disabled={exportState.active}
                        onClick={() => setJpegQuality(preset.quality)}
                        title={preset.desc}
                        className={`rounded-md border px-2 py-1.5 text-center transition ${
                          active
                            ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                            : 'border-white/[0.08] bg-[#1a1d24] text-neutral-300 hover:border-white/20 hover:text-white'
                        }`}
                      >
                        <div className="text-[11px] font-bold whitespace-nowrap">{preset.label}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Slider fino 60% a 100% */}
                <div className="mt-3">
                  <input
                    type="range"
                    min={60}
                    max={100}
                    step={1}
                    disabled={exportState.active}
                    value={jpegQuality}
                    onChange={(e) => setJpegQuality(Number(e.target.value))}
                    className="w-full"
                  />
                  <div className="mt-1 flex items-center justify-between text-[10px] text-neutral-500">
                    <span>60%</span>
                    <span className={jpegQuality >= 96 ? 'font-semibold text-emerald-300' : 'text-neutral-300'}>
                      Subamostragem: {chromaLabel}
                    </span>
                    <span>100%</span>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Estimativa de tamanho */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#14161b] px-3 py-2 text-[11px] text-neutral-300">
              <span className="flex items-center gap-1.5 text-neutral-400">
                <HardDrive className="h-3.5 w-3.5 text-sky-400" />
                Tamanho estimado:
              </span>
              <div className="flex items-center gap-2 font-mono">
                <span className="text-neutral-200">~{formatMbPt(sizeEstimate.perSpreadMB)} / lâmina</span>
                <span className="text-neutral-600">·</span>
                <span className="font-semibold text-amber-300">~{formatMbPt(sizeEstimate.totalMB)} total</span>
              </div>
            </div>
          </div>

          {/* Pasta de Destino */}
          <div className="rounded-xl border border-white/[0.08] bg-[#1e2129] p-4">
            <div className="mb-2 font-semibold text-neutral-200">Pasta de Destino</div>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={outDir || 'Selecione uma pasta de saída…'}
                className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#13151a] px-3 py-2 font-mono text-[11px] text-neutral-300 outline-none"
              />
              <button
                type="button"
                disabled={exportState.active}
                onClick={() => void handlePickFolder()}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-[#252934] px-3.5 py-2 font-semibold text-white transition hover:border-white/20 hover:bg-[#2d3240]"
              >
                <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                Escolher…
              </button>
            </div>
          </div>
        </div>

        {/* Coluna Direita: Conferência Pré-Exportação */}
        <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#1e2129] p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2.5 text-xs">
            <span className="font-bold text-white">Conferência Pré-Exportação</span>
            <span className="rounded bg-red-500/15 px-2 py-0.5 text-[11px] font-medium text-red-300">
              {counts.error} erro(s)
            </span>
            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
              {counts.warning} aviso(s)
            </span>
            {blocking.length === 0 ? (
              <span className="ml-auto font-semibold text-emerald-400">✓ Pronto para exportar</span>
            ) : (
              <span className="ml-auto flex items-center gap-1 font-semibold text-red-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                {blocking.length} bloqueante(s)
              </span>
            )}
          </div>

          <ul className="max-h-[420px] flex-1 space-y-2 overflow-y-auto pr-1">
            {issues.length === 0 ? (
              <li className="flex flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.08] bg-[#14161b] py-12 text-center text-xs text-neutral-400">
                <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-400/80" />
                Nenhum problema encontrado. Álbum pronto para o laboratório!
              </li>
            ) : null}
            {issues.map((i) => (
              <li
                key={i.id}
                className={`rounded-lg border border-white/[0.06] border-l-4 bg-[#14161b] px-3.5 py-2.5 text-xs ${
                  i.severity === 'error'
                    ? 'border-l-red-500'
                    : i.severity === 'warning'
                      ? 'border-l-amber-400'
                      : 'border-l-neutral-500'
                }`}
              >
                <div className="flex items-start gap-2">
                  <span className="flex-1 leading-relaxed text-neutral-200">{i.message}</span>
                  {i.spreadId ? (
                    <button
                      type="button"
                      onClick={() => gotoSpread(i.spreadId, i.frameId)}
                      className="shrink-0 rounded-md border border-white/10 bg-[#232732] px-2.5 py-1 text-[10px] font-semibold text-neutral-200 transition hover:border-amber-400/50 hover:text-white"
                    >
                      Ir
                    </button>
                  ) : null}
                </div>
                {i.suggestedFix ? <div className="mt-1 text-[11px] text-neutral-400">↳ {i.suggestedFix}</div> : null}
                {i.overridable ? (
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] text-neutral-300">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-amber-500"
                      checked={overrides.includes(i.id)}
                      onChange={() =>
                        store.getState().commit('Ignorar alerta de DPI', (d) => {
                          const set = new Set(d.exportOverrides ?? []);
                          if (set.has(i.id)) set.delete(i.id);
                          else set.add(i.id);
                          d.exportOverrides = Array.from(set);
                        })
                      }
                    />
                    <span>Reconheço e desejo exportar assim mesmo</span>
                  </label>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  );
}
