import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface UIState {
  sidebarCollapsed: boolean;
  activeTeamId: string | null;
  activeProjectId: string | null;
  globalSearch: string;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setActiveTeamId: (teamId: string | null) => void;
  setActiveProjectId: (projectId: string | null) => void;
  setGlobalSearch: (search: string) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      activeTeamId: null,
      activeProjectId: null,
      globalSearch: "",
      toggleSidebar: () =>
        set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
      setActiveTeamId: (teamId) => set({ activeTeamId: teamId }),
      setActiveProjectId: (projectId) => set({ activeProjectId: projectId }),
      setGlobalSearch: (search) => set({ globalSearch: search }),
    }),
    {
      name: "devsync-ui-storage",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        sidebarCollapsed: state.sidebarCollapsed,
        activeTeamId: state.activeTeamId,
        activeProjectId: state.activeProjectId,
      }),
    }
  )
);
