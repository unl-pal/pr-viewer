import { createContext, useContext } from "react";
import type { AnnouncementPriority } from "./announcer";

export type AnnouncerContextValue = {
  announce: (message: string, priority?: AnnouncementPriority) => void;
};

export const AnnouncerContext = createContext<AnnouncerContextValue | null>(
  null,
);

export function useAnnouncer() {
  const context = useContext(AnnouncerContext);
  if (!context) {
    throw new Error("useAnnouncer must be used within AnnouncerProvider");
  }
  return context;
}
