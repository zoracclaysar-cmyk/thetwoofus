export type ParticipantSlot = 'primary' | 'partner';

export interface Participant {
  clientId: string;
  name: string;
  slot: ParticipantSlot;
  timezone: string;
  color: string;
  connected: boolean;
  joinedAt: number;
  lastSeenAt: number;
}

export interface Wish {
  id: string;
  authorId: string;
  authorName: string;
  authorColor: string;
  text: string;
  createdAt: number;
}

export type TargetMode = 'real' | 'preview';

export interface RoomState {
  roomId: string;
  title: string;
  targetTimestamp: number; // Epoch ms of the synchronized midnight target
  targetTimezone: string; // IANA timezone string or 'UTC'
  targetLabel: string; // e.g., "Los Angeles Midnight"
  targetMode: TargetMode;
  previewStartedAt?: number;
  confettiCount: number;
  toastCount: number;
  celebratedAt?: number;
  participants: Participant[];
  wishes: Wish[];
  createdAt: number;
  updatedAt: number;
}

export interface ConfettiBurstEvent {
  id: string;
  seed: number;
  triggeredById: string;
  triggeredByName: string;
  intensity: 'standard' | 'finale';
  timestamp: number;
}

export interface ToastCheerEvent {
  id: string;
  triggeredById: string;
  triggeredByName: string;
  message: string;
  timestamp: number;
}

export interface TimezonePreset {
  id: string;
  label: string;
  timezone: string;
  shortCity: string;
}

// Client -> Server WebSocket messages
export type ClientMessage =
  | {
      type: 'room:join';
      roomId: string;
      clientId: string;
      name: string;
      timezone: string;
    }
  | {
      type: 'time:ping';
      clientSendTime: number;
    }
  | {
      type: 'participant:rename';
      name: string;
    }
  | {
      type: 'room:update-title';
      title: string;
    }
  | {
      type: 'room:set-target';
      timezone: string;
      label: string;
      targetTimestamp: number;
      targetMode: TargetMode;
    }
  | {
      type: 'room:start-preview';
      seconds: number;
    }
  | {
      type: 'room:reset-real';
    }
  | {
      type: 'confetti:trigger';
      intensity?: 'standard' | 'finale';
    }
  | {
      type: 'toast:send';
      message: string;
    }
  | {
      type: 'wish:create';
      id: string;
      text: string;
    }
  | {
      type: 'wish:delete';
      wishId: string;
    };

// Server -> Client WebSocket messages
export type ServerMessage =
  | {
      type: 'room:state';
      room: RoomState;
      serverNow: number;
      yourSlot: ParticipantSlot;
    }
  | {
      type: 'time:pong';
      clientSendTime: number;
      serverTime: number;
    }
  | {
      type: 'participant:updated';
      participants: Participant[];
    }
  | {
      type: 'room:updated';
      room: Pick<
        RoomState,
        | 'title'
        | 'targetTimestamp'
        | 'targetTimezone'
        | 'targetLabel'
        | 'targetMode'
        | 'previewStartedAt'
        | 'confettiCount'
        | 'toastCount'
        | 'celebratedAt'
        | 'updatedAt'
      >;
      serverNow: number;
    }
  | {
      type: 'confetti:burst';
      burst: ConfettiBurstEvent;
      confettiCount: number;
    }
  | {
      type: 'toast:cheer';
      toast: ToastCheerEvent;
      toastCount: number;
    }
  | {
      type: 'wish:created';
      wish: Wish;
    }
  | {
      type: 'wish:deleted';
      wishId: string;
    }
  | {
      type: 'error';
      message: string;
    };
