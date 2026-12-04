import type { RenderModalProps } from "@vencord/discord-types";
import { findByCodeLazy, findByPropsLazy, findStoreLazy } from "@webpack";
import { ChannelStore, MediaEngineStore, Modal, openModal, RestAPI, SelectedChannelStore, UserStore, useEffect, useRef, useState, useStateFromStores } from "@webpack/common";
import { updateRoomAudio } from "./spatialAudio";
import type { RoomUsers } from "./spatialAudio";

const GuildRoomStore = findStoreLazy("GuildRoomStore") as unknown as { getRoomUsers(id: string): RoomUsers };
const fetchRoom = findByCodeLazy("GUILD_ROOM_FETCH_SUCCESS", "rejectWithError") as (guildId: string, channelId: string) => Promise<void>;
const headphones = findByPropsLazy("HeadphonesIcon");
const envelope = findByPropsLazy("EnvelopeIcon");
const emptyUsers: RoomUsers = new Map();

type PropState = { count: number; at: number };
type Letter = { id: string; sender_id: string; text: string; at: number };
type Interactions = { letters: Letter[]; recipients: string[]; props: { duck: PropState; water: PropState } };

const nameOf = (id: string) => {
    const user = UserStore.getUser(id);
    return user?.globalName ?? user?.username ?? "Room participant";
};

async function getInteractions(path: string): Promise<Interactions> {
    return (await RestAPI.get({ url: `${path}/interactions` })).body;
}

function LetterBox({ modal, path }: { modal: RenderModalProps; path: string }) {
    const [state, setState] = useState<Interactions | null>(null);
    const [recipient, setRecipient] = useState("");
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);
    useEffect(() => {
        let closed = false;
        const refresh = () =>
            void getInteractions(path).then(
                (body) => {
                    if (!closed) setState(body);
                },
                () => {
                    if (!closed) setError("Could not load room letters.");
                },
            );
        refresh();
        const timer = setInterval(refresh, 5000);
        return () => {
            closed = true;
            clearInterval(timer);
        };
    }, [path]);

    async function send() {
        if (sending || !recipient || !message.trim()) return;
        setSending(true);
        setError("");
        setSent(false);
        try {
            await RestAPI.post({ url: `${path}/letters`, body: { recipient_id: recipient, text: message } });
            setMessage("");
            setSent(true);
        } catch {
            setError("Could not send this letter. Check that the recipient is still in the room and try again.");
        } finally {
            setSending(false);
        }
    }

    return (
        <Modal {...modal} title="Room letters" actions={[{ text: "Done", variant: "secondary", onClick: modal.onClose }]}>
            <div className="fosscord-room-letters">
                <p>Only your recipient can read the letter in this room. It expires after 30 minutes.</p>
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        void send();
                    }}
                >
                    <label>
                        To
                        <select
                            value={recipient}
                            onChange={(event) => {
                                setRecipient(event.target.value);
                                setSent(false);
                            }}
                        >
                            <option value="">Choose a participant</option>
                            {state?.recipients.map((id) => (
                                <option key={id} value={id}>
                                    {nameOf(id)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Letter
                        <textarea
                            maxLength={1000}
                            value={message}
                            onChange={(event) => {
                                setMessage(event.target.value);
                                setSent(false);
                            }}
                            rows={3}
                        />
                    </label>
                    <button className="fosscord-room-tool" type="submit" disabled={sending || !recipient || !state?.recipients.includes(recipient) || !message.trim()}>
                        {sending ? "Sending…" : "Send letter"}
                    </button>
                    {error && <p role="alert">{error}</p>}
                    {sent && <p role="status">Letter sent.</p>}
                </form>
                <h3>Received letters</h3>
                {state?.letters.length ? (
                    <ul>
                        {[...state.letters].reverse().map(({ id, sender_id, text, at }) => (
                            <li key={id}>
                                <strong>{nameOf(sender_id)}</strong>
                                <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>
                                <p>{text}</p>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p>{state ? "No letters yet." : "Loading letters…"}</p>
                )}
            </div>
        </Modal>
    );
}

export function RoomTools({ channelId }: { channelId: string }) {
    const guildId = ChannelStore.getChannel(channelId)?.guild_id;
    const connected = useStateFromStores([SelectedChannelStore], () => SelectedChannelStore.getVoiceChannelId() === channelId, [channelId]);
    const participants = useStateFromStores([GuildRoomStore as never], () => GuildRoomStore.getRoomUsers(channelId) ?? emptyUsers, [channelId]);
    const [spatial, setSpatial] = useState(() => localStorage.getItem("fosscord-room-spatial") !== "off");
    const [state, setState] = useState<Interactions | null>(null);
    const [actionError, setActionError] = useState("");
    const [working, setWorking] = useState(false);
    const lastQuack = useRef<number | undefined>(undefined);
    const path = `/guilds/${guildId}/rooms/${channelId}`;

    useEffect(() => {
        const listener = connected && spatial ? UserStore.getCurrentUser()?.id : undefined;
        updateRoomAudio(listener, participants);
    }, [connected, spatial, participants]);
    useEffect(() => () => updateRoomAudio(), []);
    useEffect(() => {
        const time = state?.props.duck.at;
        if (time === undefined || time === lastQuack.current) return;
        const previous = lastQuack.current;
        lastQuack.current = time;
        if (previous === undefined || !connected || Date.now() - time >= 4500 || MediaEngineStore.isDeaf()) return;
        const host = (window as Window & { GLOBAL_ENV?: { CDN_HOST?: string } }).GLOBAL_ENV?.CDN_HOST;
        const sound = new Audio(`${host ? `${location.protocol}//${host}` : location.origin}/soundboard-sounds/1`);
        sound.volume = 0.25;
        void sound.play().catch(() => undefined);
    }, [connected, state?.props.duck.at]);
    useEffect(() => {
        if (!connected || !guildId) return;
        void fetchRoom(guildId, channelId);
        let closed = false;
        const refresh = () =>
            void getInteractions(path).then(
                (body) => {
                    if (!closed) setState(body);
                },
                () => undefined,
            );
        refresh();
        const timer = setInterval(refresh, 4000);
        return () => {
            closed = true;
            clearInterval(timer);
        };
    }, [path, connected, guildId, channelId]);

    async function interact(action: "duck" | "water") {
        if (working) return;
        setWorking(true);
        setActionError("");
        try {
            await RestAPI.post({ url: `${path}/interactions`, body: { action } });
            setState(await getInteractions(path));
        } catch {
            setActionError("The object could not be used. Try again in a moment.");
        } finally {
            setWorking(false);
        }
    }

    if (!connected || !guildId) return null;
    const freshDuck = state?.props.duck.at && Date.now() - state.props.duck.at < 4500;
    const letterCount = state?.letters.length ?? 0;
    const waterCount = state?.props.water.count ?? 0;
    return (
        <div className="fosscord-room-tools">
            <div className="fosscord-room-dock" role="group" aria-label="Room controls">
                <div className="fosscord-room-dock-group">
                    <button
                        type="button"
                        aria-label="Spatial audio"
                        title="Spatial audio"
                        aria-pressed={spatial}
                        onClick={() => {
                            localStorage.setItem("fosscord-room-spatial", spatial ? "off" : "on");
                            setSpatial(!spatial);
                        }}
                    >
                        <headphones.HeadphonesIcon size="xs" color="currentColor" aria-hidden="true" />
                        <span className="fosscord-room-dock-label">Spatial audio</span>
                    </button>
                    <button
                        type="button"
                        title="Letters"
                        aria-label={letterCount ? `Letters (${letterCount})` : "Letters"}
                        onClick={() => openModal((modal) => <LetterBox modal={modal} path={path} />)}
                    >
                        <envelope.EnvelopeIcon size="xs" color="currentColor" aria-hidden="true" />
                        <span className="fosscord-room-dock-label">Letters</span>
                        {letterCount > 0 && (
                            <span className="fosscord-room-dock-count" aria-hidden="true">
                                {letterCount}
                            </span>
                        )}
                    </button>
                </div>
                <div className="fosscord-room-dock-group">
                    <button type="button" title="Quack" aria-label="Quack" disabled={working} onClick={() => void interact("duck")}>
                        <span key={state?.props.duck.at} className={freshDuck ? "fosscord-room-quack" : undefined} aria-hidden="true">
                            🦆
                        </span>
                        <span className="fosscord-room-dock-label">Quack</span>
                    </button>
                    <button
                        type="button"
                        title="Water plants"
                        aria-label={waterCount ? `Water plants (${waterCount})` : "Water plants"}
                        disabled={working}
                        onClick={() => void interact("water")}
                    >
                        <span
                            key={state?.props.water.at}
                            className={state?.props.water.at && Date.now() - state.props.water.at < 4500 ? "fosscord-room-water" : undefined}
                            aria-hidden="true"
                        >
                            🌱
                        </span>
                        <span className="fosscord-room-dock-label">Water plants</span>
                        {waterCount > 0 && (
                            <span className="fosscord-room-dock-count" aria-hidden="true">
                                {waterCount}
                            </span>
                        )}
                    </button>
                </div>
            </div>
            {actionError && (
                <p className="fosscord-room-dock-error" role="alert">
                    {actionError}
                </p>
            )}
        </div>
    );
}
