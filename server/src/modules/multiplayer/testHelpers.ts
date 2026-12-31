import type { openWorldConfig } from "@/sharedTypes/world/world.model";
import type { MultiplayerIo, MultiplayerSocket } from "./types";

export interface RecordedEvent {
  target: "socket" | "room" | "room-except";
  socketId?: string;
  roomId?: string;
  event: string;
  payload: unknown;
}

export class FakeSocket {
  readonly id: string;
  connected = true;
  readonly data = { userId: "test-user" };
  readonly rooms = new Set<string>();
  readonly events: Array<{ event: string; payload: unknown }> = [];
  private readonly io: FakeIo;

  constructor(io: FakeIo, id: string) {
    this.io = io;
    this.id = id;
  }

  async join(roomId: string): Promise<void> {
    this.rooms.add(roomId);
    this.io.addMember(roomId, this);
  }

  async leave(roomId: string): Promise<void> {
    this.rooms.delete(roomId);
    this.io.removeMember(roomId, this);
  }

  emit(event: string, payload: unknown): void {
    this.events.push({ event, payload });
    this.io.events.push({ target: "socket", socketId: this.id, event, payload });
  }

  to(roomId: string) {
    return {
      emit: (event: string, payload: unknown) => {
        this.io.events.push({ target: "room-except", roomId, socketId: this.id, event, payload });
        for (const member of this.io.members(roomId)) {
          if (member !== this) member.events.push({ event, payload });
        }
      },
    };
  }

  disconnect(): void {
    this.connected = false;
    for (const roomId of [...this.rooms]) {
      this.rooms.delete(roomId);
      this.io.removeMember(roomId, this);
    }
  }

  last(event: string): any {
    const found = [...this.events].reverse().find((entry) => entry.event === event);
    return found?.payload;
  }

  all(event: string): any[] {
    return this.events.filter((entry) => entry.event === event).map((entry) => entry.payload);
  }

  asSocket(): MultiplayerSocket {
    return this as unknown as MultiplayerSocket;
  }
}

export class FakeIo {
  readonly events: RecordedEvent[] = [];
  private readonly roomMembers = new Map<string, Set<FakeSocket>>();

  addMember(roomId: string, socket: FakeSocket): void {
    let members = this.roomMembers.get(roomId);
    if (!members) {
      members = new Set();
      this.roomMembers.set(roomId, members);
    }
    members.add(socket);
  }

  removeMember(roomId: string, socket: FakeSocket): void {
    this.roomMembers.get(roomId)?.delete(socket);
  }

  members(roomId: string): FakeSocket[] {
    return [...(this.roomMembers.get(roomId) ?? [])];
  }

  to(roomId: string) {
    return {
      emit: (event: string, payload: unknown) => {
        this.events.push({ target: "room", roomId, event, payload });
        for (const member of this.members(roomId)) {
          member.events.push({ event, payload });
        }
      },
    };
  }

  connect(id: string): FakeSocket {
    return new FakeSocket(this, id);
  }

  asMultiplayerIo(): MultiplayerIo {
    return this as unknown as MultiplayerIo;
  }
}

export const testWorld: openWorldConfig = {
  mode: "open",
  ground: { size: 200, texture: "grass" },
  playerSpawn: [0, 1, 0],
  spawnZones: [[0, 0, 40]],
  objects: [
    { model: "house", position: [20, 0, -15] },
    { model: "rock_b", scatter: { count: 3, center: [-25, 20], radius: 15 } },
  ],
};

export const TEST_WORLD_TIME = 1_000_000;

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
