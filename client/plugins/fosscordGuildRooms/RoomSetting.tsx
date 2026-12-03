import { Switch } from "@components/Switch";

export const LIVING_ROOM_DISABLED = 1 << 30;

export type RoomChannel = { id: string; type: number; flags: number };

export function RoomSetting({ channel, canManage, onChange }: { channel: RoomChannel; canManage: boolean; onChange: (flags: number) => void }) {
    if (channel.type !== 2) return null;

    const description = `fosscord-room-setting-description-${channel.id}`;
    const id = `fosscord-room-setting-${channel.id}`;
    return (
        <div className="fosscord-room-setting">
            <label htmlFor={id}>Living Room 2</label>
            <Switch
                id={id}
                aria-describedby={description}
                checked={(channel.flags & LIVING_ROOM_DISABLED) === 0}
                disabled={!canManage}
                onChange={(checked) => onChange(checked ? channel.flags & ~LIVING_ROOM_DISABLED : channel.flags | LIVING_ROOM_DISABLED)}
            />
            <p id={description}>Show seating and room activities in this voice channel.</p>
        </div>
    );
}
