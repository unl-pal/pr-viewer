export type AnnouncementPriority = "polite" | "assertive";

type AnnouncementListener = (
  priority: AnnouncementPriority,
  message: string,
) => void;

type ChannelState = {
  pending: string[];
  currentMessage: string | null;
  phase: "idle" | "displaying" | "clearing";
  timer: ReturnType<typeof setTimeout> | null;
};

export type LiveAnnouncerQueueOptions = {
  /** How long each message remains in the live region before clearing. */
  messageDuration?: number;
  /** Empty-region gap inserted between queued messages. */
  clearGap?: number;
};

/**
 * Priority-independent FIFO queues for persistent live-region text.
 *
 * Each message is inserted, left in place briefly, then cleared. A short empty
 * gap separates messages so repeating the same text produces a real text
 * mutation without remounting or keying the live-region element.
 */
export class LiveAnnouncerQueue {
  private readonly messageDuration: number;
  private readonly clearGap: number;
  private destroyed = false;
  private readonly channels: Record<AnnouncementPriority, ChannelState> = {
    polite: { pending: [], currentMessage: null, phase: "idle", timer: null },
    assertive: {
      pending: [],
      currentMessage: null,
      phase: "idle",
      timer: null,
    },
  };

  constructor(
    private readonly onChange: AnnouncementListener,
    options: LiveAnnouncerQueueOptions = {},
  ) {
    this.messageDuration = options.messageDuration ?? 1000;
    this.clearGap = options.clearGap ?? 120;
  }

  announce(message: string, priority: AnnouncementPriority = "polite") {
    if (this.destroyed) return;
    const normalized = message.replace(/\s+/g, " ").trim();
    if (!normalized) return;

    this.channels[priority].pending.push(normalized);
    this.pump(priority);
  }

  reset() {
    this.destroyed = false;
  }

  destroy() {
    this.destroyed = true;
    for (const priority of ["polite", "assertive"] as const) {
      const channel = this.channels[priority];
      if (channel.timer !== null) clearTimeout(channel.timer);
      channel.timer = null;
      channel.pending = [];
      const hadDisplayedMessage = channel.currentMessage !== null;
      channel.currentMessage = null;
      channel.phase = "idle";
      if (hadDisplayedMessage) this.onChange(priority, "");
    }
  }

  private pump(priority: AnnouncementPriority) {
    const channel = this.channels[priority];
    if (this.destroyed || channel.phase !== "idle") return;

    const message = channel.pending.shift();
    if (!message) return;

    channel.phase = "displaying";
    channel.currentMessage = message;
    this.onChange(priority, message);
    channel.timer = setTimeout(() => {
      channel.timer = null;
      channel.currentMessage = null;
      this.onChange(priority, "");
      channel.phase = "clearing";
      channel.timer = setTimeout(() => {
        channel.timer = null;
        channel.phase = "idle";
        this.pump(priority);
      }, this.clearGap);
    }, this.messageDuration);
  }
}
