import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Check,
  ExternalLink,
  Heart,
  Home,
  LayoutGrid,
  MonitorPlay,
  Redo2,
  Save,
  Settings,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react';
import type { ImageAsset, Project } from '@/lib/album/types';
import { ALBUM_PRESETS, getPresetById } from '@/lib/album/labs';
import {
  EditorContext,
  createEditorStore,
  currentSpread,
  findSpread,
  useEd,
  useEditorStore,
  type ViewMode,
} from '@/lib/album/store';
import {
  BORDER_PRESETS,
  canvasLabel,
  changeSpec,
  computeUsage,
  emptySpread,
  flipSpreadHorizontal,
  layoutWithKey,
  moveImageBetweenSpreads,
  moveImageToNewSpreadAt,
  nameCompare,
  removeImageFromSpread,
  rotateSpreadPhotos,
  updateSettings,
  type MoveImageResult,
} from '@/lib/album/ops';
import { totalPages } from '@/lib/album/geometry';
import { validateProject } from '@/lib/album/validate';
import { getDesktop } from '@/lib/electronApi';
import { usePrefs } from '@/lib/prefsStore';
import { CanvasArea } from './CanvasArea';
import { Timeline } from './Timeline';
import { Tray } from './Tray';
import { TemplateDrawer } from './TemplateDrawer';
import { PhotoAdjustDrawer } from './PhotoAdjustDrawer';
import { StoryboardView } from './StoryboardView';
import { PresentView } from './PresentView';
import { LightboxModal } from './LightboxModal';
import { ContextMenu, type ContextMenuState } from './ContextMenu';
import { AutoBuildModal, ExportModal } from './Modals';

type ModalKind = null | 'autobuild' | 'export';

interface EditorProps {
  initialProject: Project;
  onExitHome: () => void;
}

export function Editor({ initialProject, onExitHome }: EditorProps) {
  const [store] = useState(() => createEditorStore(initialProject));
  return (
    <EditorContext.Provider value={store}>
      <Shell onExitHome={onExitHome} />
    </EditorContext.Provider>
  );
}

function Shell({ onExitHome }: { onExitHome: () => void }) {
  const store = useEditorStore();
  const viewMode = useEd((s) => s.viewMode);
  const lightboxImageId = useEd((s) => s.lightboxImageId);
  const cutFrameSource = useEd((s) => s.cutFrameSource);
  const project = useEd((s) => s.project);
  const [modal, setModal] = useState<ModalKind>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [trayHeight, setTrayHeight] = useState(235);
  const closeModal = useCallback(() => setModal(null), []);

  const saveProject = useCallback(
    async (forceSaveAs = false) => {
      const st = store.getState();
      const doc = st.transientBefore ?? st.project;
      const v = st.version;
      st.set({ saveState: 'saving' });
      const res = await getDesktop().saveProjectFile(doc, forceSaveAs);
      if (res.ok && res.filePath) {
        store.setState((s) => ({
          project: { ...s.project, filePath: res.filePath },
          saveState: s.version === v ? 'saved' : 'dirty',
        }));
        if (forceSaveAs) st.toast(`Salvo em ${res.filePath}`, 'ok');
      } else if (res.canceled) {
        st.set({ saveState: st.project.filePath ? 'saved' : 'dirty' });
      } else {
        st.set({ saveState: 'error' });
        st.toast(res.error ?? 'Erro ao salvar arquivo .viva', 'error');
      }
    },
    [store],
  );

  const openInPhotoshop = useCallback(
    async (img: ImageAsset) => {
      const desktop = getDesktop();
      const res = await desktop.openInPhotoshop(img.filePath);
      if (res.ok) {
        store.getState().toast(`Abrindo "${img.fileName}" no Adobe Photoshop…`, 'info');
        return;
      }
      if (res.reason === 'PHOTOSHOP_NOT_FOUND') {
        store.getState().toast('Localize o Photoshop.exe para abrir a foto.', 'warn');
        const picked = await desktop.pickPhotoshopExe();
        if (picked.ok && picked.path) {
          const retry = await desktop.openInPhotoshop(img.filePath);
          if (retry.ok) store.getState().toast(`Abrindo "${img.fileName}" no Adobe Photoshop…`, 'info');
        }
        return;
      }
      store.getState().toast(res.error ?? 'Não foi possível abrir no Photoshop.', 'error');
    },
    [store],
  );

  // Watch project image folders and listen for live Photoshop updates
  useEffect(() => {
    const desktop = getDesktop();
    void desktop.watchProjectFiles(Object.values(store.getState().project.images));
    const unsubUpdate = desktop.onImageUpdatedFromDisk((updatedAsset) => {
      const st = store.getState();
      if (!st.project.images[updatedAsset.id]) return;
      st.commit('Atualização automática do Photoshop', (d) => {
        const prev = d.images[updatedAsset.id];
        if (!prev) return;
        d.images[updatedAsset.id] = {
          ...updatedAsset,
          rating: prev.rating,
          colorLabel: prev.colorLabel,
          isFavorite: prev.isFavorite,
          faces: prev.faces,
          adjustments: prev.adjustments,
        };
      });
      st.toast(`Foto "${updatedAsset.fileName}" atualizada após edição no Photoshop.`, 'ok');
    });
    return () => unsubUpdate();
  }, [store]);

  // Autosave to disk when the project already has a .viva filePath
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = store.subscribe((s, prev) => {
      if (s.version !== prev.version && s.project.filePath) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (!store.getState().transientBefore) void saveProject(false);
        }, 1800);
      }
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, [store, saveProject]);

  // Native Electron menu commands
  useEffect(() => {
    return getDesktop().onMenuCommand((cmd) => {
      const st = store.getState();
      if (cmd === 'save-album') void saveProject(false);
      else if (cmd === 'save-album-as') void saveProject(true);
      else if (cmd === 'export-album') setModal('export');
      else if (cmd === 'undo') st.undo();
      else if (cmd === 'redo') st.redo();
      else if (cmd === 'mode-editor') st.set({ viewMode: 'editor' });
      else if (cmd === 'mode-storyboard') st.set({ viewMode: 'storyboard' });
      else if (cmd === 'mode-present') st.set({ viewMode: 'present' });
      else if (cmd === 'open-photoshop') {
        const sp = currentSpread(st);
        const frame = sp?.frames.find((f) => f.id === st.selectedFrameId);
        const targetId = frame?.imageId ?? st.traySelection[0];
        const img = targetId ? st.project.images[targetId] : undefined;
        if (img) void openInPhotoshop(img);
        else st.toast('Selecione uma foto no spread ou na bandeja.', 'info');
      }
    });
  }, [store, saveProject, openInPhotoshop]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const st = store.getState();
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        st.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveProject(e.shiftKey);
        return;
      }
      if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (e.shiftKey) {
          setModal('export');
          return;
        }
        const sp = currentSpread(st);
        const frame = sp?.frames.find((f) => f.id === st.selectedFrameId);
        const targetId = frame?.imageId ?? st.traySelection[0];
        const img = targetId ? st.project.images[targetId] : undefined;
        if (img) void openInPhotoshop(img);
        else st.toast('Selecione uma foto para abrir no Photoshop.', 'info');
        return;
      }

      if (modal || st.lightboxImageId) {
        if (e.key === 'Escape') {
          if (modal) closeModal();
          if (st.lightboxImageId) st.set({ lightboxImageId: null });
        }
        return;
      }

      if (st.viewMode === 'present') return;

      const spread = currentSpread(st);

      if (mod && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (!spread || !st.project.spreads.length) return;
        e.preventDefault();
        const curIdx = Math.max(0, Math.min(st.current, st.project.spreads.length - 1));
        const targetIdx = e.key === 'ArrowLeft' ? curIdx - 1 : curIdx + 1;
        const targetSpread = st.project.spreads[targetIdx];
        if (!targetSpread) return;
        const frame =
          spread.frames.find((f) => f.id === st.selectedFrameId && Boolean(f.imageId)) ??
          spread.frames.find((f) => Boolean(f.imageId));
        if (!frame?.imageId) {
          st.toast('Nenhuma foto na lâmina atual para mover.', 'info');
          return;
        }
        const imageId = frame.imageId;
        let res: MoveImageResult = { moved: false, targetIndex: targetIdx, removedEmptySource: false };
        st.commit('Mover foto para outra lâmina', (d) => {
          res = moveImageBetweenSpreads(d, spread.id, targetSpread.id, imageId);
        });
        if (res.moved) {
          st.setCurrent(res.targetIndex);
          st.toast(
            res.removedEmptySource
              ? `Foto movida para ${canvasLabel(res.targetIndex)} (lâmina vazia removida)`
              : `Foto movida para ${canvasLabel(res.targetIndex)}`,
            'ok',
          );
        } else {
          st.toast('Não foi possível mover para esta lâmina (limite de 12 fotos).', 'warn');
        }
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'x') {
        const frame = spread?.frames.find((f) => f.id === st.selectedFrameId && Boolean(f.imageId));
        if (spread && frame?.imageId) {
          e.preventDefault();
          st.set({ cutFrameSource: { spreadId: spread.id, frameId: frame.id, imageId: frame.imageId } });
          st.toast('Foto recortada. Vá até a lâmina de destino e pressione Ctrl+V para colar (Esc cancela).', 'info');
        }
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'v') {
        const cut = st.cutFrameSource;
        if (!cut || !spread) return;
        e.preventDefault();
        if (cut.spreadId === spread.id) {
          st.toast('Navegue para outra lâmina para colar a foto recortada.', 'info');
          return;
        }
        let res: MoveImageResult = { moved: false, targetIndex: st.current, removedEmptySource: false };
        st.commit('Colar foto na lâmina', (d) => {
          res = moveImageBetweenSpreads(d, cut.spreadId, spread.id, cut.imageId);
        });
        st.set({ cutFrameSource: null });
        if (res.moved) {
          st.setCurrent(res.targetIndex);
          st.toast(
            res.removedEmptySource
              ? `Foto colada na ${canvasLabel(res.targetIndex)} (lâmina vazia removida)`
              : `Foto colada na ${canvasLabel(res.targetIndex)}`,
            'ok',
          );
        } else {
          st.toast('Não foi possível colar nesta lâmina (limite de 12 fotos ou origem inexistente).', 'warn');
        }
        return;
      }

      switch (e.key) {
        case 'ArrowRight':
          e.preventDefault();
          st.cycle(1);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          st.cycle(-1);
          break;
        case 'Enter':
          if (st.cycling) {
            e.preventDefault();
            st.confirmCycling();
          }
          break;
        case 'Escape':
          if (st.cycling) st.cancelCycling();
          else if (st.cutFrameSource) {
            st.set({ cutFrameSource: null });
            st.toast('Recorte cancelado.', 'info');
          } else st.set({ selectedFrameId: null, traySelection: [] });
          break;
        case 'ArrowUp':
        case 'PageUp':
          e.preventDefault();
          st.setCurrent(st.current - 1);
          break;
        case 'ArrowDown':
        case 'PageDown':
          e.preventDefault();
          st.setCurrent(st.current + 1);
          break;
        case ' ': {
          const sp = currentSpread(st);
          const frame = sp?.frames.find((f) => f.id === st.selectedFrameId);
          const targetId = frame?.imageId ?? st.traySelection[0];
          if (targetId && st.project.images[targetId]) {
            e.preventDefault();
            st.set({ lightboxImageId: targetId });
          }
          break;
        }
        case 'Delete':
        case 'Backspace': {
          const f = spread?.frames.find((fr) => fr.id === st.selectedFrameId);
          if (!spread || !f?.imageId) break;
          e.preventDefault();
          const imageId = f.imageId;
          st.commit('Remover foto da lâmina', (d) => {
            const s = findSpread(d, spread.id);
            if (s) removeImageFromSpread(d, s, imageId);
          });
          st.set({ selectedFrameId: null });
          break;
        }
        case 'l':
        case 'L':
          if (spread) {
            const locked = !spread.layout.locked;
            st.commit(locked ? 'Travar lâmina' : 'Destravar lâmina', (d) => {
              const s = findSpread(d, spread.id);
              if (s) s.layout.locked = locked;
            });
          }
          break;
        case 'm':
        case 'M':
          if (spread && spread.frames.length) {
            st.commit('Espelhar lâmina', (d) => {
              const s = findSpread(d, spread.id);
              if (s) flipSpreadHorizontal(d, s);
            });
          }
          break;
        case 't':
        case 'T':
          if (spread && spread.frames.length >= 2) {
            st.commit('Alternar posição das fotos', (d) => {
              const s = findSpread(d, spread.id);
              if (s) rotateSpreadPhotos(d, s);
            });
          }
          break;
        case 'g':
        case 'G':
          st.set({ viewMode: st.viewMode === 'storyboard' ? 'editor' : 'storyboard' });
          break;
        case 'f':
        case 'F':
          st.set({ viewMode: 'present' });
          break;
        case 'a':
        case 'A': {
          if (mod || e.altKey || st.viewMode !== 'editor') break;
          const opening = !st.adjustOpen;
          const hasValidSelected = Boolean(
            st.selectedFrameId && spread?.frames.some((f) => f.id === st.selectedFrameId && f.imageId),
          );
          const firstWithImage = spread?.frames.find((f) => Boolean(f.imageId));
          st.set({
            adjustOpen: opening,
            ...(opening && !hasValidSelected && firstWithImage ? { selectedFrameId: firstWithImage.id } : {}),
          });
          break;
        }
        case '\\': {
          if (mod || e.altKey || e.repeat) break;
          const activeFrame =
            spread?.frames.find((f) => f.id === st.selectedFrameId && Boolean(f.imageId)) ??
            spread?.frames.find((f) => Boolean(f.imageId));
          const activeImageId = activeFrame?.imageId ?? st.traySelection[0] ?? null;
          if (activeImageId) {
            e.preventDefault();
            if (st.bypassAdjustImageId !== activeImageId) {
              st.set({ bypassAdjustImageId: activeImageId });
            }
          }
          break;
        }
        default:
          if (/^[0-5]$/.test(e.key) && st.traySelection.length) {
            const rating = Number(e.key) as 0 | 1 | 2 | 3 | 4 | 5;
            const ids = st.traySelection;
            st.commit(`Classificar ${rating}★`, (d) => ids.forEach((id) => d.images[id] && (d.images[id].rating = rating)));
          }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === '\\' && store.getState().bypassAdjustImageId !== null) {
        store.getState().set({ bypassAdjustImageId: null });
      }
    };
    const onBlur = () => {
      if (store.getState().bypassAdjustImageId !== null) {
        store.getState().set({ bypassAdjustImageId: null });
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [store, modal, closeModal, saveProject, openInPhotoshop]);

  // Resizable splitter drag handler
  const startResizeTray = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = trayHeight;
    const move = (ev: PointerEvent) => {
      setTrayHeight(Math.max(150, Math.min(460, startH + (startY - ev.clientY))));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const lightboxList = useMemo(() => Object.values(project.images).sort(nameCompare), [project.images]);
  const lightboxAsset = lightboxImageId ? project.images[lightboxImageId] : undefined;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#111318] text-neutral-100">
      <StatusBar
        onExitHome={onExitHome}
        onSave={() => void saveProject(false)}
        openModal={setModal}
      />

      {viewMode === 'storyboard' ? (
        <StoryboardView />
      ) : (
        <>
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <CanvasArea
              onOpenPhotoshop={(img) => void openInPhotoshop(img)}
              onOpenContextMenu={setContextMenu}
              onOpenLightbox={(img) => store.getState().set({ lightboxImageId: img.id })}
              onOpenAutoBuild={() => setModal('autobuild')}
            />
            <TemplateDrawer />
            <PhotoAdjustDrawer />
          </div>
          <Timeline />
          <div
            onPointerDown={startResizeTray}
            className="h-1.5 shrink-0 cursor-row-resize border-y border-white/5 bg-[#0e1015] transition hover:bg-amber-500/60"
            title="Arraste para redimensionar a bandeja de fotos"
          />
          <Tray
            heightPx={trayHeight}
            onAutoBuild={() => setModal('autobuild')}
            onOpenContextMenu={setContextMenu}
            onOpenLightbox={(img) => store.getState().set({ lightboxImageId: img.id })}
          />
        </>
      )}

      {viewMode === 'present' ? <PresentView /> : null}
      {modal === 'autobuild' ? <AutoBuildModal onClose={closeModal} /> : null}
      {modal === 'export' ? <ExportModal onClose={closeModal} /> : null}

      {lightboxAsset ? (
        <LightboxModal
          image={lightboxAsset}
          list={lightboxList}
          onSelectImage={(id) => store.getState().set({ lightboxImageId: id })}
          onClose={() => store.getState().set({ lightboxImageId: null })}
          onOpenPhotoshop={(img) => void openInPhotoshop(img)}
          onToggleFavorite={(img) =>
            store.getState().commit(img.isFavorite ? 'Desfavoritar' : 'Favoritar', (d) => {
              if (d.images[img.id]) d.images[img.id].isFavorite = !d.images[img.id].isFavorite;
            })
          }
          onSetRating={(img, r) =>
            store.getState().commit(`Classificar ${r}★`, (d) => {
              if (d.images[img.id]) d.images[img.id].rating = r;
            })
          }
        />
      ) : null}

      {contextMenu ? (
        <ContextMenu
          menu={contextMenu}
          onClose={() => setContextMenu(null)}
          onOpenPhotoshop={(img) => void openInPhotoshop(img)}
          onAdjustPhoto={(img, frameId) => {
            const st = store.getState();
            const sp = currentSpread(st);
            const targetFrameId = frameId ?? sp?.frames.find((f) => f.imageId === img.id)?.id ?? null;
            st.set({ selectedFrameId: targetFrameId, adjustOpen: true });
          }}
          onOpenLightbox={(img) => store.getState().set({ lightboxImageId: img.id })}
          onRevealInExplorer={(img) => void getDesktop().openFolderInExplorer(img.filePath, true)}
          onToggleFavorite={(img) =>
            store.getState().commit(img.isFavorite ? 'Desfavoritar' : 'Favoritar', (d) => {
              if (d.images[img.id]) d.images[img.id].isFavorite = !d.images[img.id].isFavorite;
            })
          }
          onSetRating={(img, r) =>
            store.getState().commit(`Classificar ${r}★`, (d) => {
              if (d.images[img.id]) d.images[img.id].rating = r;
            })
          }
          onMakePanoramic={(img) => {
            const st = store.getState();
            st.commit('Nova lâmina panorâmica', (d) => {
              const s = emptySpread();
              layoutWithKey(d, s, [img.id], '0~F');
              d.spreads.push(s);
            });
            st.setCurrent(store.getState().project.spreads.length - 1);
          }}
          onRemoveFromSpread={(spreadId, imageId) => {
            store.getState().commit('Remover foto da lâmina', (d) => {
              const s = findSpread(d, spreadId);
              if (s) removeImageFromSpread(d, s, imageId);
            });
            store.getState().set({ selectedFrameId: null });
          }}
          spreads={project.spreads.map((s, index) => ({
            id: s.id,
            index,
            photoCount: s.frames.filter((f) => Boolean(f.imageId)).length,
          }))}
          currentSpreadIndex={
            contextMenu.spreadId ? project.spreads.findIndex((s) => s.id === contextMenu.spreadId) : -1
          }
          canPasteCutImage={Boolean(
            cutFrameSource && contextMenu.spreadId && cutFrameSource.spreadId !== contextMenu.spreadId,
          )}
          onMoveToSpread={(fromSpreadId, toSpreadId, imageId) => {
            const st = store.getState();
            let res: MoveImageResult = { moved: false, targetIndex: st.current, removedEmptySource: false };
            st.commit('Mover foto para outra lâmina', (d) => {
              res = moveImageBetweenSpreads(d, fromSpreadId, toSpreadId, imageId);
            });
            if (res.moved) {
              if (st.cutFrameSource?.spreadId === fromSpreadId && st.cutFrameSource.imageId === imageId) {
                st.set({ cutFrameSource: null });
              }
              st.setCurrent(res.targetIndex);
              st.toast(
                res.removedEmptySource
                  ? `Foto movida para ${canvasLabel(res.targetIndex)} (lâmina vazia removida)`
                  : `Foto movida para ${canvasLabel(res.targetIndex)}`,
                'ok',
              );
            } else {
              st.toast('Não foi possível mover para esta lâmina (limite de 12 fotos).', 'warn');
            }
          }}
          onMoveToNewSpread={(fromSpreadId, insertIndex, imageId) => {
            const st = store.getState();
            let res: MoveImageResult = { moved: false, targetIndex: insertIndex, removedEmptySource: false };
            st.commit('Extrair foto para nova lâmina', (d) => {
              res = moveImageToNewSpreadAt(d, fromSpreadId, insertIndex, imageId);
            });
            if (res.moved) {
              if (st.cutFrameSource?.spreadId === fromSpreadId && st.cutFrameSource.imageId === imageId) {
                st.set({ cutFrameSource: null });
              }
              st.setCurrent(res.targetIndex);
              st.toast(
                res.removedEmptySource
                  ? `Foto extraída para nova ${canvasLabel(res.targetIndex)} (lâmina vazia removida)`
                  : `Foto extraída para nova ${canvasLabel(res.targetIndex)}`,
                'ok',
              );
            }
          }}
          onCutFromSpread={(spreadId, frameId, imageId) => {
            const st = store.getState();
            const resolvedFrameId =
              frameId ?? findSpread(st.project, spreadId)?.frames.find((f) => f.imageId === imageId)?.id;
            if (!resolvedFrameId) return;
            st.set({ cutFrameSource: { spreadId, frameId: resolvedFrameId, imageId } });
            st.toast('Foto recortada. Vá até a lâmina de destino e pressione Ctrl+V para colar (Esc cancela).', 'info');
          }}
          onPasteCutToSpread={(toSpreadId) => {
            const st = store.getState();
            const cut = st.cutFrameSource;
            if (!cut || cut.spreadId === toSpreadId) return;
            let res: MoveImageResult = { moved: false, targetIndex: st.current, removedEmptySource: false };
            st.commit('Colar foto na lâmina', (d) => {
              res = moveImageBetweenSpreads(d, cut.spreadId, toSpreadId, cut.imageId);
            });
            st.set({ cutFrameSource: null });
            if (res.moved) {
              st.setCurrent(res.targetIndex);
              st.toast(
                res.removedEmptySource
                  ? `Foto colada na ${canvasLabel(res.targetIndex)} (lâmina vazia removida)`
                  : `Foto colada na ${canvasLabel(res.targetIndex)}`,
                'ok',
              );
            } else {
              st.toast('Não foi possível colar nesta lâmina (limite de 12 fotos ou origem inexistente).', 'warn');
            }
          }}
        />
      ) : null}

      <Toasts />
    </div>
  );
}

const FRAME_BORDER_SWATCHES = [
  { color: '#ffffff', label: 'Branco' },
  { color: '#111111', label: 'Preto' },
  { color: '#f4efe6', label: 'Off-White' },
  { color: '#d4af37', label: 'Dourado' },
] as const;

const BG_COLOR_SWATCHES = [
  { color: '#ffffff', label: 'Branco' },
  { color: '#f4efe6', label: 'Off-White' },
  { color: '#e5e7eb', label: 'Cinza' },
  { color: '#1c1e24', label: 'Chumbo' },
  { color: '#0a0a0a', label: 'Preto' },
] as const;

function Popover({ label, children, wide }: { label: ReactNode; children: ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
          open
            ? 'border-amber-400/50 bg-[#232734] text-white shadow-sm'
            : 'border-white/10 bg-[#1e212b] text-neutral-200 hover:border-white/20 hover:bg-[#252936] hover:text-white'
        }`}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className={`absolute right-0 top-full z-50 mt-2 ${
              wide ? 'w-[340px]' : 'w-60'
            } max-h-[82vh] overflow-y-auto rounded-xl border border-white/10 bg-[#181b22]/95 p-4 shadow-[0_24px_60px_rgba(0,0,0,0.75)] backdrop-blur-xl`}
          >
            {children}
          </div>
        </>
      ) : null}
    </div>
  );
}

function StatusBar({
  onExitHome,
  onSave,
  openModal,
}: {
  onExitHome: () => void;
  onSave: () => void;
  openModal: (m: ModalKind) => void;
}) {
  const project = useEd((s) => s.project);
  const viewMode = useEd((s) => s.viewMode);
  const saveState = useEd((s) => s.saveState);
  const overlays = useEd((s) => s.overlays);
  const canUndo = useEd((s) => s.undoStack.length > 0);
  const canRedo = useEd((s) => s.redoStack.length > 0);
  const store = useEditorStore();
  const st = store.getState();

  const usage = useMemo(() => computeUsage(project), [project]);
  const totalImgs = Object.keys(project.images).length;
  const used = Object.keys(project.images).filter((id) => usage.has(id)).length;
  const pages = totalPages(project);
  const settings = project.settings;

  const issues = useMemo(() => validateProject(project), [project]);
  const warnCount = issues.filter((i) => i.severity === 'error' || i.severity === 'warning').length;

  const setSetting = (label: string, patch: Partial<Project['settings']>, key?: string) =>
    st.commit(label, (d) => updateSettings(d, patch), key);

  const frameBorderMM = settings.frameBorderMM ?? 0;
  const frameBorderColor = settings.frameBorderColor || '#ffffff';
  const panoramicFullBleed = settings.panoramicFullBleed ?? true;
  const symmetricPageMargin = Boolean(settings.symmetricPageMargin);

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-white/10 bg-[#16181f] px-3.5">
      <button
        onClick={onExitHome}
        className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-neutral-300 transition hover:bg-white/10 hover:text-white"
        title="Voltar para a tela inicial"
      >
        <Home className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Início</span>
      </button>

      <input
        defaultValue={project.name}
        key={project.name}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v && v !== project.name) st.commit('Renomear álbum', (d) => void (d.name = v.slice(0, 120)));
        }}
        className="w-36 rounded-lg border border-transparent bg-transparent px-2 py-1 text-xs font-bold text-white outline-none transition hover:border-white/10 hover:bg-white/5 focus:border-amber-400/50 focus:bg-[#1e212b]"
      />

      <span className="h-5 w-px shrink-0 bg-white/10" />

      {/* Album size selector: fixed presets + current custom spec if active */}
      <select
        value={project.albumSpec.id}
        onChange={(e) => {
          if (e.target.value === 'preset_custom') return;
          const next = getPresetById(e.target.value);
          st.commit(`Alterar tamanho para ${next.name}`, (d) => changeSpec(d, next));
          st.toast(`Tamanho alterado para ${next.name} (${next.spreadWidthCM}×${next.spreadHeightCM} cm)`, 'ok');
        }}
        title="Tamanho do álbum (300 DPI)"
        className="rounded-lg border border-white/10 bg-[#1e212b] px-2.5 py-1 text-xs font-semibold text-amber-300 outline-none transition hover:border-amber-400/40 focus:border-amber-400/60"
      >
        {project.albumSpec.id === 'preset_custom' ? (
          <option value="preset_custom" className="bg-[#181b22] text-white">
            {project.albumSpec.name} ({project.albumSpec.spreadWidthCM}×{project.albumSpec.spreadHeightCM} cm)
          </option>
        ) : null}
        {ALBUM_PRESETS.map((p) => (
          <option key={p.id} value={p.id} className="bg-[#181b22] text-white">
            {p.name} ({p.spreadWidthCM}×{p.spreadHeightCM} cm)
          </option>
        ))}
      </select>

      <div className="flex items-center gap-0.5">
        <button
          disabled={!canUndo}
          onClick={() => st.undo()}
          className="rounded-lg p-1.5 text-neutral-300 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
          title="Desfazer (Ctrl+Z)"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          disabled={!canRedo}
          onClick={() => st.redo()}
          className="rounded-lg p-1.5 text-neutral-300 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
          title="Refazer (Ctrl+Shift+Z)"
        >
          <Redo2 className="h-4 w-4" />
        </button>
      </div>

      <span className="h-5 w-px shrink-0 bg-white/10" />

      {/* Segmented View Mode Switcher */}
      <div className="flex rounded-lg border border-white/10 bg-[#0e1015] p-0.5 text-[11px]">
        {(
          [
            ['editor', 'Editor', null],
            ['storyboard', 'Storyboard (G)', LayoutGrid],
            ['present', 'Apresentação (F)', MonitorPlay],
          ] as const
        ).map(([mode, label, Icon]) => (
          <button
            key={mode}
            onClick={() => st.set({ viewMode: mode as ViewMode })}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
              viewMode === mode
                ? 'bg-[#252936] text-white shadow-sm ring-1 ring-white/10'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            {Icon ? <Icon className="h-3 w-3" /> : null}
            {label}
          </button>
        ))}
      </div>

      {/* Center KPIs */}
      <div className="mx-auto flex min-w-0 items-center gap-3 text-xs text-neutral-300">
        <span className="whitespace-nowrap">
          <b className="text-white">{project.spreads.length}</b> lâminas{' '}
          <span className="text-neutral-500">({pages} págs.)</span>
        </span>
        <span className="hidden whitespace-nowrap lg:inline">
          <b className="text-white">{used}</b>/{totalImgs} fotos
        </span>
        <div className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-white/10 xl:block">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all"
            style={{ width: `${totalImgs ? (used / totalImgs) * 100 : 0}%` }}
          />
        </div>
      </div>

      {/* Borders, Spacing & Background Popover */}
      <Popover
        label={
          <>
            <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
            Bordas &amp; Fundo
          </>
        }
        wide
      >
        <div className="space-y-4 text-xs">
          {/* 4 Quick Border Presets */}
          <div>
            <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-neutral-400">
              Presets de Borda
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {BORDER_PRESETS.map((p) => {
                const active =
                  Math.abs(settings.outerMargin - p.outerMargin) < 0.01 &&
                  Math.abs(settings.photoSpacing - p.photoSpacing) < 0.01 &&
                  symmetricPageMargin === p.symmetricPageMargin &&
                  panoramicFullBleed === p.panoramicFullBleed &&
                  Math.abs(frameBorderMM - p.frameBorderMM) < 0.05;
                return (
                  <button
                    key={p.id}
                    onClick={() =>
                      setSetting(`Preset ${p.label}`, {
                        outerMargin: p.outerMargin,
                        photoSpacing: p.photoSpacing,
                        symmetricPageMargin: p.symmetricPageMargin,
                        panoramicFullBleed: p.panoramicFullBleed,
                        frameBorderMM: p.frameBorderMM,
                      })
                    }
                    className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition ${
                      active
                        ? 'border-amber-400/70 bg-amber-500/15 text-white ring-1 ring-amber-400/30'
                        : 'border-white/10 bg-[#1e212b] text-neutral-300 hover:border-white/20 hover:bg-[#252936]'
                    }`}
                  >
                    <span className="font-semibold">{p.label}</span>
                    <span className="text-[10px] text-neutral-400">{p.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 border-t border-white/10 pt-3">
            <div>
              <div className="mb-1 flex justify-between text-neutral-300">
                <span>Margem da Lâmina</span>
                <span className="font-semibold tabular-nums text-white">{settings.outerMargin} mm</span>
              </div>
              <input
                type="range"
                min={0}
                max={30}
                step={1}
                value={settings.outerMargin}
                onChange={(e) => setSetting('Alterar margem', { outerMargin: Number(e.target.value) }, 'set:margin')}
                className="w-full accent-amber-500"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-neutral-300">
                <span>Espaço entre Fotos</span>
                <span className="font-semibold tabular-nums text-white">{settings.photoSpacing} mm</span>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                step={0.5}
                value={settings.photoSpacing}
                onChange={(e) => setSetting('Alterar espaçamento', { photoSpacing: Number(e.target.value) }, 'set:spacing')}
                className="w-full accent-amber-500"
              />
            </div>

            <div className="space-y-1.5 pt-0.5">
              <label className="flex cursor-pointer items-center gap-2 text-neutral-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={symmetricPageMargin}
                  onChange={(e) => setSetting('Margem simétrica na dobra', { symmetricPageMargin: e.target.checked })}
                  className="accent-amber-500"
                />
                Margem simétrica na dobra
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-neutral-300 hover:text-white">
                <input
                  type="checkbox"
                  checked={panoramicFullBleed}
                  onChange={(e) => setSetting('Panorâmicas sem margem', { panoramicFullBleed: e.target.checked })}
                  className="accent-amber-500"
                />
                Panorâmicas sem margem (sangria total)
              </label>
            </div>
          </div>

          {/* Photo Frame Border (Filete) */}
          <div className="space-y-2.5 border-t border-white/10 pt-3">
            <div>
              <div className="mb-1 flex justify-between text-neutral-300">
                <span>Filete na Foto</span>
                <span className="font-semibold tabular-nums text-white">
                  {frameBorderMM === 0 ? 'Desligado' : `${frameBorderMM.toFixed(1)} mm`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={5}
                step={0.2}
                value={frameBorderMM}
                onChange={(e) =>
                  setSetting('Alterar espessura do filete', { frameBorderMM: Number(e.target.value) }, 'set:frame-border')
                }
                className="w-full accent-amber-500"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-neutral-300">Cor do filete</span>
              <div className="flex items-center gap-1.5">
                {FRAME_BORDER_SWATCHES.map((sw) => {
                  const selected = frameBorderColor.toLowerCase() === sw.color;
                  return (
                    <button
                      key={sw.color}
                      type="button"
                      title={sw.label}
                      onClick={() => setSetting('Alterar cor do filete', { frameBorderColor: sw.color })}
                      className={`h-5 w-5 rounded-full border transition ${
                        selected ? 'scale-110 ring-2 ring-amber-400 ring-offset-1 ring-offset-[#181b22]' : 'border-white/25 hover:scale-105'
                      }`}
                      style={{ backgroundColor: sw.color }}
                    />
                  );
                })}
                <input
                  type="color"
                  value={frameBorderColor}
                  onChange={(e) => setSetting('Alterar cor do filete', { frameBorderColor: e.target.value }, 'set:border-color')}
                  title="Escolher cor personalizada do filete"
                  className="h-6 w-7 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                />
              </div>
            </div>
          </div>

          {/* Default Spread Background */}
          <div className="border-t border-white/10 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-neutral-300">Cor de Fundo padrão</span>
              <div className="flex items-center gap-1.5">
                {BG_COLOR_SWATCHES.map((sw) => {
                  const selected = settings.background.color.toLowerCase() === sw.color;
                  return (
                    <button
                      key={sw.color}
                      type="button"
                      title={sw.label}
                      onClick={() => setSetting('Alterar fundo', { background: { color: sw.color } })}
                      className={`h-5 w-5 rounded-full border transition ${
                        selected ? 'scale-110 ring-2 ring-amber-400 ring-offset-1 ring-offset-[#181b22]' : 'border-white/25 hover:scale-105'
                      }`}
                      style={{ backgroundColor: sw.color }}
                    />
                  );
                })}
                <input
                  type="color"
                  value={settings.background.color}
                  onChange={(e) => setSetting('Alterar fundo', { background: { color: e.target.value } }, 'set:bg')}
                  title="Escolher cor personalizada de fundo"
                  className="h-6 w-7 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-white/10 pt-2.5">
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              Visualização
            </div>
            <label className="flex cursor-pointer items-center gap-2 py-1 text-neutral-300 hover:text-white">
              <input
                type="checkbox"
                checked={overlays.fold}
                onChange={(e) => st.set({ overlays: { ...overlays, fold: e.target.checked } })}
                className="accent-amber-500"
              />
              Mostrar dobra central
            </label>
            <label className="flex cursor-pointer items-center gap-2 py-1 text-neutral-300 hover:text-white">
              <input
                type="checkbox"
                checked={overlays.diag}
                onChange={(e) => st.set({ overlays: { ...overlays, diag: e.target.checked } })}
                className="accent-amber-500"
              />
              Mostrar selo de corte e DPI
            </label>
          </div>
        </div>
      </Popover>

      <span className="h-5 w-px shrink-0 bg-white/10" />

      <button
        onClick={() => void getDesktop().pickPhotoshopExe()}
        className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-neutral-300 transition hover:bg-white/10 hover:text-white"
        title="Configurar caminho do Adobe Photoshop"
      >
        <ExternalLink className="h-3.5 w-3.5 text-sky-400" />
        <span className="hidden xl:inline">Photoshop</span>
      </button>

      <button
        onClick={onSave}
        className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-neutral-200 transition hover:bg-white/10"
        title="Salvar projeto (.viva) (Ctrl+S)"
      >
        {saveState === 'saved' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Save className="h-3.5 w-3.5 text-amber-300" />}
        <span>{saveState === 'saving' ? 'Salvando…' : saveState === 'saved' ? 'Salvo' : 'Salvar'}</span>
      </button>

      {warnCount > 0 ? (
        <button
          onClick={() => openModal('export')}
          className="flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
          title="Ver avisos de pré-impressão"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          {warnCount}
        </button>
      ) : null}

      <button
        onClick={() => openModal('export')}
        className="rounded-lg bg-gradient-to-b from-amber-400 to-amber-500 px-4 py-1.5 text-xs font-extrabold tracking-wide text-neutral-950 shadow-[0_2px_12px_rgba(245,158,11,0.35)] transition hover:from-amber-300 hover:to-amber-400"
      >
        EXPORTAR
      </button>

      <span className="h-5 w-px shrink-0 bg-white/10" />

      <div className="flex items-center gap-0.5">
        <button
          onClick={() => usePrefs.getState().openSettings('settings')}
          className="rounded-lg p-1.5 text-neutral-300 transition hover:bg-white/10 hover:text-white"
          title="Configurações (Ctrl+,)"
        >
          <Settings className="h-4 w-4" />
        </button>
        <button
          onClick={() => usePrefs.getState().openSettings('about')}
          className="rounded-lg p-1.5 text-neutral-300 transition hover:bg-white/10 hover:text-rose-300"
          title="Sobre o App & Doações"
        >
          <Heart className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}

function Toasts() {
  const toasts = useEd((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[95] flex flex-col items-end gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`rounded-md px-3.5 py-2 text-xs font-medium text-white shadow-xl ${
            t.tone === 'error'
              ? 'bg-red-600'
              : t.tone === 'warn'
                ? 'bg-amber-600'
                : t.tone === 'ok'
                  ? 'bg-emerald-600'
                  : 'bg-neutral-700'
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
