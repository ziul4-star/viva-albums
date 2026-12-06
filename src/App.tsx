import { useEffect, useState } from 'react';
import type { AlbumPresetId, Project } from '@/lib/album/types';
import { getDesktop } from '@/lib/electronApi';
import { usePrefs } from '@/lib/prefsStore';
import { WelcomeScreen, NewAlbumWizard } from '@/components/WelcomeScreen';
import { Editor } from '@/components/editor/Editor';
import { AppSettingsModal } from '@/components/AppSettingsModal';

export function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [newWizardPreset, setNewWizardPreset] = useState<AlbumPresetId | null>(null);
  const hasProject = Boolean(project);

  useEffect(() => {
    void getDesktop().setEditorActive(hasProject);
  }, [hasProject]);

  useEffect(() => {
    void usePrefs.getState().loadPrefs();
    const desktop = getDesktop();
    const unsubOpen = desktop.onProjectOpenedFromOS((proj) => {
      setNewWizardPreset(null);
      setProject(proj);
    });
    const unsubMenu = desktop.onMenuCommand((cmd) => {
      if (cmd === 'new-album') {
        setNewWizardPreset((prev) => prev ?? 'preset_30x30');
      } else if (cmd === 'open-album') {
        void desktop.openProjectFileDialog().then((res) => {
          if (res.ok && res.project) {
            setNewWizardPreset(null);
            setProject(res.project);
          }
        });
      } else if (cmd === 'open-settings') {
        usePrefs.getState().openSettings('settings');
      } else if (cmd === 'open-about') {
        usePrefs.getState().openSettings('about');
      } else if (cmd === 'open-donations') {
        usePrefs.getState().openSettings('donations');
      }
    });
    return () => {
      unsubOpen();
      unsubMenu();
    };
  }, []);

  return (
    <>
      {project ? (
        <Editor key={project.id} initialProject={project} onExitHome={() => setProject(null)} />
      ) : (
        <WelcomeScreen
          onOpenProject={setProject}
          onRequestNewAlbum={(presetId) => setNewWizardPreset((prev) => prev ?? presetId)}
        />
      )}
      {newWizardPreset ? (
        <NewAlbumWizard
          initialPresetId={newWizardPreset}
          onClose={() => setNewWizardPreset(null)}
          onCreated={(p) => {
            setNewWizardPreset(null);
            setProject(p);
          }}
        />
      ) : null}
      <AppSettingsModal />
    </>
  );
}
