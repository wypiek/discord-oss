import { route } from "@spacebar/api/middlewares";
import { Channel, Member, Relationship, VoiceState } from "@spacebar/database";
import { GuildRooms } from "@spacebar/database/voice/GuildRooms";
import { ChannelType } from "@spacebar/schemas";
import { ChannelFlags, DiscordApiErrors, emitEvent, FieldErrors, getPermission, Snowflake } from "@spacebar/util";
import { Request, Router } from "express";
import { HTTPError } from "lambert-server";

const router = Router({ mergeParams: true });

async function roomAccess(req: Request) {
    const guildId = req.params.guild_id as string;
    const roomId = req.params.room_id as string;
    if (!/^\d{1,20}$/.test(roomId) || !/^\d{1,20}$/.test(guildId)) throw DiscordApiErrors.UNKNOWN_CHANNEL;
    const [channel, membership] = await Promise.all([
        Channel.findOneBy({ id: roomId, guild_id: guildId, type: ChannelType.GUILD_VOICE }),
        Member.exists({ where: { guild_id: guildId, id: req.user_id } }),
    ]);
    if (!channel || !membership || new ChannelFlags(channel.flags).has("LIVING_ROOM_DISABLED")) throw DiscordApiErrors.UNKNOWN_CHANNEL;
    const permissions = await getPermission(req.user_id, guildId, channel);
    permissions.hasThrow("VIEW_CHANNEL");
    permissions.hasThrow("CONNECT");
    const connected = (await VoiceState.find({ where: { guild_id: guildId, channel_id: roomId }, select: { user_id: true } })).map((state) => state.user_id);
    return { guildId, roomId, connected, permissions };
}

function readPosition(value: unknown) {
    if (value === undefined) return undefined;
    const { x, y } = (value ?? {}) as { x?: number; y?: number };
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100)
        throw FieldErrors({ position: { code: "BASE_TYPE_CHOICES", message: "Choose a position within the room." } });
    return { x, y };
}

function readSeat(value: unknown): number | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 22)
        throw FieldErrors({ seat: { code: "BASE_TYPE_CHOICES", message: "Choose a seat in the room." } });
    return value;
}

router.get("/", route({ responses: { 200: {} } }), async (req, res) => {
    const { roomId, connected } = await roomAccess(req);
    res.json(GuildRooms.snapshot(roomId, connected));
});

router.post("/connect", route({ responses: { 200: {} } }), async (req, res) => {
    const { guildId, roomId, connected } = await roomAccess(req);
    const position = readPosition(req.body?.position);
    const seat = readSeat(req.body?.seat);
    if (!connected.includes(req.user_id)) return res.json(GuildRooms.snapshot(roomId, connected, req.user_id));
    const data = GuildRooms.update(roomId, req.user_id, connected, { position, seat });
    await emitEvent({ event: "GUILD_ROOM_UPDATE", guild_id: guildId, channel_id: roomId, data });
    res.json(data);
});

router.post("/update", route({ responses: { 200: {} } }), async (req, res) => {
    const { guildId, roomId, connected, permissions } = await roomAccess(req);
    if (!connected.includes(req.user_id)) throw DiscordApiErrors.TARGET_USER_IS_NOT_CONNECTED_TO_VOICE;
    const position = readPosition(req.body?.user_position);
    const seat = readSeat(req.body?.user_seat);
    const background = req.body?.background;
    if (background !== undefined) {
        permissions.hasThrow("MANAGE_CHANNELS");
        if (background !== 0 && background !== 1) throw FieldErrors({ background: { code: "BASE_TYPE_CHOICES", message: "Choose an available room layout." } });
    }
    const data = GuildRooms.update(roomId, req.user_id, connected, { position, seat, background });
    await emitEvent({ event: "GUILD_ROOM_UPDATE", guild_id: guildId, channel_id: roomId, data });
    res.json(data);
});

async function connectedRoom(req: Request) {
    const room = await roomAccess(req);
    if (!room.connected.includes(req.user_id)) throw DiscordApiErrors.TARGET_USER_IS_NOT_CONNECTED_TO_VOICE;
    return room;
}

router.get("/interactions", route({ responses: { 200: {} } }), async (req, res) => {
    const { roomId, connected } = await connectedRoom(req);
    const state = GuildRooms.interactions(roomId, req.user_id);
    const blocked = await Relationship.blockedAmong(req.user_id, [...new Set([...connected, ...state.letters.map(({ sender_id }) => sender_id)])]);
    res.set("Cache-Control", "no-store").json({
        props: state.props,
        recipients: connected.filter((id) => id !== req.user_id && !blocked.has(id)),
        letters: state.letters.filter(({ sender_id }) => !blocked.has(sender_id)),
    });
});

router.post("/interactions", route({ responses: { 204: {}, 400: {}, 429: {} } }), async (req, res) => {
    const { roomId } = await connectedRoom(req);
    const action = req.body?.action;
    if (action !== "duck" && action !== "water") throw FieldErrors({ action: { code: "BASE_TYPE_CHOICES", message: "Choose a room object." } });
    if (!GuildRooms.interact(roomId, action)) throw new HTTPError("This object was just used. Try again in a moment.", 429);
    res.sendStatus(204);
});

router.post("/letters", route({ responses: { 204: {}, 400: {}, 429: {} } }), async (req, res) => {
    const { roomId, connected } = await connectedRoom(req);
    const recipient = req.body?.recipient_id;
    const message = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (typeof recipient !== "string" || recipient === req.user_id || !connected.includes(recipient) || (await Relationship.isBlockedBetween(req.user_id, recipient)))
        throw DiscordApiErrors.CANNOT_MESSAGE_USER;
    if (!message || message.length > 1000) throw FieldErrors({ text: { code: "BASE_TYPE_BAD_LENGTH", message: "Write between 1 and 1000 characters." } });
    if (!GuildRooms.sendLetter(roomId, recipient, { id: Snowflake.generate(), sender_id: req.user_id, text: message, at: Date.now() }))
        throw new HTTPError("Could not send right now. Try again in a moment.", 429);
    res.sendStatus(204);
});

export default router;
