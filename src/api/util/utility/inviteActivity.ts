import { createHash } from "node:crypto";
import { Channel, Message, Role } from "@spacebar/database";
import { ChannelPermissionOverwriteType, ChannelType, MessageType } from "@spacebar/schemas";
import { Permissions, Snowflake } from "@spacebar/util";

const HOUR = 3_600_000;

export async function inviteActivity(guildId: string, inviteCode: string, now = Date.now()) {
    const [everyone, channels] = await Promise.all([
        Role.findOne({ where: { guild_id: guildId, id: guildId }, select: { id: true, permissions: true } }),
        Channel.find({ where: { guild_id: guildId, type: ChannelType.GUILD_TEXT }, select: { id: true, nsfw: true, permission_overwrites: true } }),
    ]);
    if (!everyone) return null;
    const publicChannels = channels.filter((channel) => {
        if (channel.nsfw) return false;
        const overwrites = (channel.permission_overwrites ?? []).filter((entry) => entry.type === ChannelPermissionOverwriteType.role && entry.id === guildId);
        const permissions = new Permissions(Permissions.channelPermission(overwrites, BigInt(everyone.permissions), guildId));
        return permissions.has("VIEW_CHANNEL") && permissions.has("READ_MESSAGE_HISTORY");
    });
    if (!publicChannels.length) return null;
    const floor = (BigInt(Math.max(0, now - 7 * 24 * HOUR - Snowflake.EPOCH)) << 22n).toString();
    const hour = `((message.id >> 22) + ${Snowflake.EPOCH}) / ${HOUR}`;
    const rows = await Message.createQueryBuilder("message")
        .select(hour, "hour")
        .addSelect("COUNT(*)", "count")
        .where("message.guild_id = :guildId AND message.id >= :floor", { guildId, floor })
        .andWhere("message.channel_id IN (:...channelIds)", { channelIds: publicChannels.map(({ id }) => id) })
        .andWhere("message.type IN (:...types)", { types: [MessageType.DEFAULT, MessageType.REPLY] })
        .andWhere("(message.flags & 64) = 0")
        .groupBy(hour)
        .getRawMany<{ hour: number | string; count: string }>();
    const hours = Array<number>(24).fill(0);
    const days = Array<number>(7).fill(0);
    for (const row of rows) {
        const date = new Date(Number(row.hour) * HOUR);
        hours[date.getUTCHours()] += Number(row.count);
        days[date.getUTCDay()] += Number(row.count);
    }
    if (!rows.length) return null;
    const default_view = createHash("sha256").update(inviteCode).digest()[0] < 128 ? "chart" : "summary";
    return { hours, days, created_at: new Date(Snowflake.timestampOf(guildId)).toISOString(), default_view };
}
