type Position = { x: number; y: number };
type Seat = { position: Position; seat: number };
type RoomAction = "duck" | "water";
type Letter = { id: string; sender_id: string; text: string; at: number };
type PropState = { count: number; at: number };
type Room = {
    background: number;
    users: Map<string, Seat>;
    touched: number;
    props: Record<RoomAction, PropState>;
    inbox: Map<string, Letter[]>;
    lastLetter: Map<string, number>;
};
const rooms = new Map<string, Room>();
const keepFor = 3_600_000;
const letterLifetime = 30 * 60_000;
const emptyProps = () => ({ duck: { count: 0, at: 0 }, water: { count: 0, at: 0 } });
const defaultSeat = { seat: 0, position: { x: 50, y: 50 } };

function findRoom(roomId: string) {
    const room = rooms.get(roomId);
    if (room && room.touched >= Date.now() - keepFor) return room;
    rooms.delete(roomId);
}

function touchRoom(roomId: string): Room {
    const now = Date.now();
    const room = findRoom(roomId) ?? { background: 1, users: new Map(), props: emptyProps(), inbox: new Map(), lastLetter: new Map(), touched: now };
    room.touched = now;
    rooms.set(roomId, room);
    return room;
}

setInterval(() => {
    for (const id of rooms.keys()) findRoom(id);
}, keepFor).unref();

export const GuildRooms = {
    snapshot(roomId: string, connected: string[], joining?: string) {
        const users = new Set(connected);
        if (joining) users.add(joining);
        const room = findRoom(roomId);
        return {
            room_id: roomId,
            background: room?.background ?? 1,
            users: [...users].map((id) => ({ user_id: id, ...(room?.users.get(id) ?? defaultSeat) })),
            objects: { 1: [], 2: [] },
        };
    },
    update(roomId: string, userId: string, connected: string[], changes: Partial<Seat> & { background?: number }) {
        const room = touchRoom(roomId);
        const allowed = new Set([...connected, userId]);
        for (const id of room.users.keys()) if (!allowed.has(id)) room.users.delete(id);
        if (changes.background !== undefined) {
            if (changes.background !== room.background) room.users.clear();
            room.background = changes.background;
        }
        const previous = room.users.get(userId);
        room.users.set(userId, {
            position: changes.position ?? previous?.position ?? defaultSeat.position,
            seat: changes.seat ?? previous?.seat ?? defaultSeat.seat,
        });
        return this.snapshot(roomId, connected, userId);
    },
    interactions(roomId: string, userId: string) {
        const room = findRoom(roomId);
        return { props: room?.props ?? emptyProps(), letters: (room?.inbox.get(userId) ?? []).filter(({ at }) => at > Date.now() - letterLifetime) };
    },
    interact(roomId: string, action: RoomAction) {
        const room = touchRoom(roomId);
        const now = Date.now();
        const previous = room.props[action];
        if (previous.at + (action === "duck" ? 2000 : 5000) > now) return false;
        room.props[action] = { count: previous.count + 1, at: now };
        return true;
    },
    sendLetter(roomId: string, recipientId: string, letter: Letter) {
        const room = touchRoom(roomId);
        for (const [id, at] of room.lastLetter) if (at + 5000 <= letter.at) room.lastLetter.delete(id);
        if (room.lastLetter.has(letter.sender_id)) return false;
        for (const [id, inbox] of room.inbox) {
            const active = inbox.filter(({ at }) => at > letter.at - letterLifetime);
            if (active.length) room.inbox.set(id, active);
            else room.inbox.delete(id);
        }
        if (room.inbox.size >= 100 && !room.inbox.has(recipientId)) return false;
        const inbox = room.inbox.get(recipientId) ?? [];
        room.inbox.set(recipientId, [...inbox.slice(-19), letter]);
        room.lastLetter.set(letter.sender_id, letter.at);
        return true;
    },
    leave(roomId: string, userId: string) {
        return findRoom(roomId)?.users.delete(userId) ?? false;
    },
};
