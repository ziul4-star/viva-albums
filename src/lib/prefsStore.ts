import { create } from 'zustand';
import type { AppPreferences } from './album/types';
import { getDesktop } from './electronApi';

export type SettingsTab = 'settings' | 'about' | 'donations';

interface PrefsState {
  prefs: AppPreferences | null;
  settingsTab: SettingsTab | null;
  loadPrefs: () => Promise<void>;
  updatePrefs: (patch: Partial<AppPreferences>) => Promise<void>;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
}

export const usePrefs = create<PrefsState>((set) => ({
  prefs: null,
  settingsTab: null,
  loadPrefs: async () => {
    const prefs = await getDesktop().getPreferences();
    set({ prefs });
  },
  updatePrefs: async (patch) => {
    const prefs = await getDesktop().setPreferences(patch);
    set({ prefs });
  },
  openSettings: (tab = 'settings') => set({ settingsTab: tab }),
  closeSettings: () => set({ settingsTab: null }),
}));
