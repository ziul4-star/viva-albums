import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardCopy,
  ClipboardPaste,
  Contrast,
  Eye,
  Layers,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { ImageAsset, PhotoAdjustments, Project } from '@/lib/album/types';
import {
  DEFAULT_PHOTO_ADJUSTMENTS,
  clampPhotoAdjustments,
  computeMatchExposureDelta,
  hasPhotoAdjustments,
  normalizePhotoAdjustments,
} from '@/lib/album/colorAdjust';
import { imageSrc } from '@/lib/album/geometry';
import { currentSpread, useEd, useEditorStore } from '@/lib/album/store';

type AdjustKey = keyof PhotoAdjustments;

interface SliderSpec {
  key: AdjustKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  decimals?: number;
  isTemperature?: boolean;
}

const SLIDERS: readonly SliderSpec[] = [
  { key: 'exposure', label: 'Exposição', min: -1.5, max: 1.5, step: 0.05, unit: ' EV', decimals: 2 },
  { key: 'highlights', label: 'Altas Luzes', min: -50, max: 50, step: 1 },
  { key: 'shadows', label: 'Sombras', min: -50, max: 50, step: 1 },
  { key: 'contrast', label: 'Contraste', min: -50, max: 50, step: 1 },
  { key: 'temperature', label: 'Temperatura', min: -40, max: 40, step: 1, isTemperature: true },
  { key: 'saturation', label: 'Saturação', min: -100, max: 50, step: 1 },
];

function formatValue(spec: SliderSpec, value: number): string {
  const num = spec.decimals ? value.toFixed(spec.decimals) : String(Math.round(value));
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${num}${spec.unit ?? ''}`;
}

function setImageAdjustments(draft: Project, imageId: string, next: Partial<PhotoAdjustments> | undefined) {
  const asset = draft.images[imageId];
  if (!asset) return;
  const normalized = normalizePhotoAdjustments(next);
  if (normalized) {
    asset.adjustments = normalized;
  } else {
    delete asset.adjustments;
  }
}

async function sampleRgba64(img: ImageAsset): Promise<Uint8ClampedArray> {
  const res = await fetch(imageSrc(img, 0));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponível');
    ctx.drawImage(bitmap, 0, 0, 64, 64);
    return ctx.getImageData(0, 0, 64, 64).data;
  } finally {
    bitmap.close();
  }
}

export function PhotoAdjustDrawer() {
  const adjustOpen = useEd((s) => s.adjustOpen);
  const project = useEd((s) => s.project);
  const current = useEd((s) => s.current);
  const selectedFrameId = useEd((s) => s.selectedFrameId);
  const copiedAdjustments = useEd((s) => s.copiedAdjustments);
  const bypassAdjustImageId = useEd((s) => s.bypassAdjustImageId);
  const store = useEditorStore();

  const [refImageId, setRefImageId] = useState<string>('');
  const [matching, setMatching] = useState(false);

  const dragSessionRef = useRef<{
    imageId: string;
    label: string;
    latest: PhotoAdjustments;
    cleanup?: () => void;
  } | null>(null);

  const spread = currentSpread({ project, current });

  const photoFrames = useMemo(() => {
    if (!spread) return [];
    return spread.frames
      .map((frame, index) => {
        const img = frame.imageId ? project.images[frame.imageId] : undefined;
        return img ? { frame, img, index } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [spread, project.images]);

  const activeEntry = useMemo(() => {
    if (!photoFrames.length) return null;
    if (selectedFrameId) {
      const found = photoFrames.find((p) => p.frame.id === selectedFrameId);
      if (found) return found;
    }
    return photoFrames[0];
  }, [photoFrames, selectedFrameId]);

  const activeImage = activeEntry?.img;

  const otherDistinctPhotos = useMemo(() => {
    if (!activeImage) return [];
    const seen = new Set<string>([activeImage.id]);
    const list: Array<{ img: ImageAsset; frameLabel: string }> = [];
    photoFrames.forEach((entry, idx) => {
      if (seen.has(entry.img.id)) return;
      seen.add(entry.img.id);
      list.push({ img: entry.img, frameLabel: `Foto ${idx + 1}` });
    });
    return list;
  }, [photoFrames, activeImage]);

  useEffect(() => {
    if (!otherDistinctPhotos.length) {
      if (refImageId) setRefImageId('');
      return;
    }
    if (!otherDistinctPhotos.some((p) => p.img.id === refImageId)) {
      setRefImageId(otherDistinctPhotos[0].img.id);
    }
  }, [otherDistinctPhotos, refImageId]);

  const finishDragSession = () => {
    const sess = dragSessionRef.current;
    if (!sess) return;
    dragSessionRef.current = null;
    sess.cleanup?.();
    store.getState().endTransient(sess.label, (d) => {
      setImageAdjustments(d, sess.imageId, sess.latest);
    });
  };

  useEffect(() => {
    return () => {
      const sess = dragSessionRef.current;
      if (sess) {
        dragSessionRef.current = null;
        sess.cleanup?.();
        store.getState().endTransient(sess.label, (d) => {
          setImageAdjustments(d, sess.imageId, sess.latest);
        });
      }
      if (store.getState().bypassAdjustImageId) {
        store.getState().set({ bypassAdjustImageId: null });
      }
    };
  }, [store]);

  useEffect(() => {
    if (!adjustOpen) {
      finishDragSession();
      if (store.getState().bypassAdjustImageId) {
        store.getState().set({ bypassAdjustImageId: null });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjustOpen]);

  if (!adjustOpen) return null;

  const currentAdj = clampPhotoAdjustments(activeImage?.adjustments ?? DEFAULT_PHOTO_ADJUSTMENTS);
  const hasAdj = hasPhotoAdjustments(activeImage?.adjustments);
  const isBypassing = Boolean(activeImage && bypassAdjustImageId === activeImage.id);
  const isBW = currentAdj.saturation === -100;

  const startSliderPointer = (spec: SliderSpec) => {
    if (!activeImage) return;
    if (dragSessionRef.current) finishDragSession();

    const st = store.getState();
    st.beginTransient();

    const onUp = () => finishDragSession();
    window.addEventListener('pointerup', onUp, { once: true });
    window.addEventListener('pointercancel', onUp, { once: true });

    dragSessionRef.current = {
      imageId: activeImage.id,
      label: `Ajustar ${spec.label}`,
      latest: currentAdj,
      cleanup: () => {
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      },
    };
  };

  const handleSliderChange = (spec: SliderSpec, rawValue: number) => {
    if (!activeImage) return;
    const nextAdj = clampPhotoAdjustments({ ...currentAdj, [spec.key]: rawValue });
    const sess = dragSessionRef.current;
    if (sess && sess.imageId === activeImage.id) {
      sess.latest = nextAdj;
      store.getState().updateTransient((d) => {
        setImageAdjustments(d, activeImage.id, nextAdj);
      });
    } else {
      store.getState().commit(
        `Ajustar ${spec.label}`,
        (d) => {
          setImageAdjustments(d, activeImage.id, nextAdj);
        },
        `adj-${activeImage.id}-${spec.key}`,
      );
    }
  };

  const resetSingleField = (spec: SliderSpec) => {
    if (!activeImage) return;
    if (currentAdj[spec.key] === 0) return;
    const nextAdj = clampPhotoAdjustments({ ...currentAdj, [spec.key]: 0 });
    store.getState().commit(`Zerar ${spec.label}`, (d) => {
      setImageAdjustments(d, activeImage.id, nextAdj);
    });
  };

  const handleMatchLight = async () => {
    if (!activeImage || !otherDistinctPhotos.length || matching) return;
    const refEntry = otherDistinctPhotos.find((p) => p.img.id === refImageId) ?? otherDistinctPhotos[0];
    if (!refEntry) return;

    setMatching(true);
    try {
      const [targetData, refData] = await Promise.all([
        sampleRgba64(activeImage),
        sampleRgba64(refEntry.img),
      ]);
      const delta = computeMatchExposureDelta(targetData, refData, refEntry.img.adjustments);
      const nextAdj = clampPhotoAdjustments({
        ...currentAdj,
        exposure: delta.exposure,
        temperature: delta.temperature,
      });
      store.getState().commit('Igualar luz com foto vizinha', (d) => {
        setImageAdjustments(d, activeImage.id, nextAdj);
      });
      const evStr = delta.exposure >= 0 ? `+${delta.exposure.toFixed(2)}` : delta.exposure.toFixed(2);
      const tempStr = delta.temperature >= 0 ? `+${delta.temperature}` : String(delta.temperature);
      store.getState().toast(`Luz igualada (${evStr} EV · Temp ${tempStr})`, 'ok');
    } catch {
      store.getState().toast('Não foi possível analisar a foto vizinha para igualar a luz.', 'warn');
    } finally {
      setMatching(false);
    }
  };

  const handleToggleBW = () => {
    if (!activeImage) return;
    const nextSat = isBW ? 0 : -100;
    const nextAdj = clampPhotoAdjustments({ ...currentAdj, saturation: nextSat });
    store.getState().commit(isBW ? 'Remover P&B' : 'Converter para P&B', (d) => {
      setImageAdjustments(d, activeImage.id, nextAdj);
    });
  };

  const handleCopy = () => {
    if (!activeImage) return;
    store.getState().set({ copiedAdjustments: clampPhotoAdjustments(activeImage.adjustments) });
    store.getState().toast('Ajustes copiados', 'info');
  };

  const handlePaste = () => {
    if (!activeImage || !copiedAdjustments) return;
    store.getState().commit('Colar ajustes na foto', (d) => {
      setImageAdjustments(d, activeImage.id, copiedAdjustments);
    });
  };

  const handlePasteSpread = () => {
    if (!activeImage || !otherDistinctPhotos.length) return;
    const sourceAdj = activeImage.adjustments;
    store.getState().commit('Colar ajustes na lâmina', (d) => {
      for (const other of otherDistinctPhotos) {
        setImageAdjustments(d, other.img.id, sourceAdj);
      }
    });
    store.getState().toast(`Ajustes aplicados em ${otherDistinctPhotos.length} outra(s) foto(s) da lâmina`, 'ok');
  };

  const handleResetPhoto = () => {
    if (!activeImage || !hasAdj) return;
    store.getState().commit('Resetar ajustes da foto', (d) => {
      setImageAdjustments(d, activeImage.id, undefined);
    });
  };

  return (
    <aside className="flex w-72 shrink-0 flex-col border-l border-white/10 bg-[#16181f]">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
        <div className="min-w-0 pr-2">
          <div className="text-xs font-bold text-white">Ajustar Foto</div>
          <div className="truncate text-[10px] text-neutral-400" title={activeImage?.fileName}>
            {activeImage
              ? activeImage.fileName
              : spread
                ? 'Nenhuma foto nesta lâmina'
                : 'Nenhuma lâmina'}
          </div>
        </div>
        <button
          onClick={() => store.getState().set({ adjustOpen: false, bypassAdjustImageId: null })}
          className="shrink-0 rounded-lg p-1 text-neutral-400 transition hover:bg-white/10 hover:text-white"
          title="Fechar painel (A)"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Corpo */}
      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-3">
        {!activeImage ? (
          <div className="py-10 text-center text-xs text-neutral-500">
            Adicione ou selecione uma foto na lâmina para ajustar luz e cor.
          </div>
        ) : (
          <>
            {/* Chips de seleção rápida quando a lâmina tiver 2+ quadros com foto */}
            {photoFrames.length >= 2 ? (
              <div className="flex flex-wrap gap-1.5">
                {photoFrames.map((entry, idx) => {
                  const isActive = entry.frame.id === activeEntry?.frame.id;
                  const entryHasAdj = hasPhotoAdjustments(entry.img.adjustments);
                  return (
                    <button
                      key={entry.frame.id}
                      onClick={() => store.getState().set({ selectedFrameId: entry.frame.id })}
                      title={entry.img.fileName}
                      className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                        isActive
                          ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                          : 'border-white/10 bg-[#1c1f27] text-neutral-300 hover:border-white/25 hover:bg-[#232732]'
                      }`}
                    >
                      <span>Foto {idx + 1}</span>
                      {entryHasAdj ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* Bloco Igualar Luz */}
            {otherDistinctPhotos.length >= 1 ? (
              <div className="space-y-2 rounded-xl border border-white/10 bg-[#1c1f27] p-2.5">
                {otherDistinctPhotos.length >= 2 ? (
                  <div className="flex items-center justify-between gap-2 text-[10px] text-neutral-400">
                    <span className="shrink-0">Referência:</span>
                    <select
                      value={refImageId}
                      onChange={(e) => setRefImageId(e.target.value)}
                      className="min-w-0 flex-1 truncate rounded-md border border-white/10 bg-[#14161c] px-1.5 py-1 text-[11px] text-neutral-200 outline-none focus:border-amber-400/60"
                    >
                      {otherDistinctPhotos.map((p) => (
                        <option key={p.img.id} value={p.img.id}>
                          {p.frameLabel} · {p.img.fileName}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <button
                  onClick={handleMatchLight}
                  disabled={matching}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:border-amber-400/60 hover:bg-amber-500/25 disabled:cursor-wait disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  {matching ? 'Analisando luz…' : 'Igualar Luz com Foto Vizinha'}
                </button>
              </div>
            ) : null}

            {/* 6 Sliders Finos */}
            <div className="space-y-3">
              {SLIDERS.map((spec) => {
                const value = currentAdj[spec.key];
                const nonZero = Math.abs(value) > 1e-6;
                return (
                  <div key={spec.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span
                        onDoubleClick={() => resetSingleField(spec)}
                        title="Duplo clique para zerar"
                        className={`cursor-pointer select-none font-medium transition ${
                          nonZero ? 'text-neutral-100' : 'text-neutral-400 hover:text-neutral-200'
                        }`}
                      >
                        {spec.label}
                      </span>
                      <span
                        onDoubleClick={() => resetSingleField(spec)}
                        title="Duplo clique para zerar"
                        className={`cursor-pointer select-none font-mono text-[10px] tabular-nums transition ${
                          nonZero ? 'font-semibold text-amber-300' : 'text-neutral-500 hover:text-neutral-300'
                        }`}
                      >
                        {formatValue(spec, value)}
                      </span>
                    </div>
                    <div className="relative flex items-center">
                      {spec.isTemperature ? (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 h-[5px] rounded-full opacity-65"
                          style={{
                            background:
                              'linear-gradient(to right, #3b82f6 0%, #94a3b8 50%, #f59e0b 100%)',
                          }}
                        />
                      ) : null}
                      <input
                        type="range"
                        min={spec.min}
                        max={spec.max}
                        step={spec.step}
                        value={value}
                        onPointerDown={() => startSliderPointer(spec)}
                        onChange={(e) => handleSliderChange(spec, Number(e.target.value))}
                        onBlur={finishDragSession}
                        className="relative z-10 w-full"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Ações rápidas */}
            <div className="space-y-1.5 border-t border-white/10 pt-3">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  disabled={!hasAdj}
                  onPointerDown={() => {
                    if (hasAdj) store.getState().set({ bypassAdjustImageId: activeImage.id });
                  }}
                  onPointerUp={() => store.getState().set({ bypassAdjustImageId: null })}
                  onPointerLeave={() => {
                    if (isBypassing) store.getState().set({ bypassAdjustImageId: null });
                  }}
                  onPointerCancel={() => store.getState().set({ bypassAdjustImageId: null })}
                  onBlur={() => {
                    if (isBypassing) store.getState().set({ bypassAdjustImageId: null });
                  }}
                  title="Segure para ver original (ou tecla \)"
                  className={`flex items-center justify-between gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                    isBypassing
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-[#1c1f27] text-neutral-200 hover:border-white/25 hover:bg-[#232732]'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5" />
                    Antes/Depois
                  </span>
                  <kbd className="rounded bg-black/40 px-1 py-0.5 font-mono text-[9px] text-neutral-400">
                    \
                  </kbd>
                </button>

                <button
                  onClick={handleToggleBW}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                    isBW
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                      : 'border-white/10 bg-[#1c1f27] text-neutral-200 hover:border-white/25 hover:bg-[#232732]'
                  }`}
                >
                  <Contrast className="h-3.5 w-3.5" />
                  P&amp;B
                </button>

                <button
                  onClick={handleCopy}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#1c1f27] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200 transition hover:border-white/25 hover:bg-[#232732]"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  Copiar
                </button>

                <button
                  onClick={handlePaste}
                  disabled={!copiedAdjustments}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#1c1f27] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200 transition hover:border-white/25 hover:bg-[#232732] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  Colar
                </button>
              </div>

              {otherDistinctPhotos.length >= 1 ? (
                <button
                  onClick={handlePasteSpread}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#1c1f27] px-2.5 py-1.5 text-[11px] font-medium text-neutral-200 transition hover:border-white/25 hover:bg-[#232732]"
                >
                  <Layers className="h-3.5 w-3.5" />
                  Colar na lâmina
                </button>
              ) : null}

              <button
                onClick={handleResetPhoto}
                disabled={!hasAdj}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#1c1f27] px-2.5 py-1.5 text-[11px] font-medium text-neutral-300 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Resetar Foto
              </button>
            </div>
          </>
        )}
      </div>

      {/* Rodapé discreto */}
      <div className="border-t border-white/10 px-3.5 py-2 text-[10px] leading-snug text-neutral-500">
        Ajuste não-destrutivo · salvo no projeto .viva (arquivo original intacto)
      </div>
    </aside>
  );
}
