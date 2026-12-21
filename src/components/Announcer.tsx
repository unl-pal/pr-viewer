import { useEffect, useMemo, useState, type ReactNode } from "react";
import { LiveAnnouncerQueue, type AnnouncementPriority } from "../announcer";
import {
  AnnouncerContext,
  type AnnouncerContextValue,
} from "../announcerContext";

export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<
    Record<AnnouncementPriority, string>
  >({
    polite: "",
    assertive: "",
  });
  const [queue] = useState(
    () =>
      new LiveAnnouncerQueue((priority, message) => {
        setMessages((current) => ({ ...current, [priority]: message }));
      }),
  );

  useEffect(() => {
    queue.reset();
    return () => queue.destroy();
  }, [queue]);

  const value = useMemo<AnnouncerContextValue>(
    () => ({
      announce: (message, priority = "polite") =>
        queue.announce(message, priority),
    }),
    [queue],
  );

  return (
    <AnnouncerContext.Provider value={value}>
      <div
        aria-atomic="true"
        aria-live="polite"
        className="visually-hidden"
        role="status"
      >
        {messages.polite}
      </div>
      <div
        aria-atomic="true"
        aria-live="assertive"
        className="visually-hidden"
        role="alert"
      >
        {messages.assertive}
      </div>
      {children}
    </AnnouncerContext.Provider>
  );
}
