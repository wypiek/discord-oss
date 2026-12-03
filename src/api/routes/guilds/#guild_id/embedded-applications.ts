import { activityApplication } from "@spacebar/api/activities";
import { listAppChannelActivities } from "@spacebar/api/activities/appChannels";
import { route } from "@spacebar/api/middlewares";
import { Channel } from "@spacebar/database";
import { DiscordApiErrors, getPermission } from "@spacebar/util";
import { Router } from "express";

const router = Router({ mergeParams: true });

router.get("/", route({ permission: "MANAGE_CHANNELS", responses: { 200: {} } }), async (req, res) => {
    const guildId = req.params.guild_id as string;
    const channelId = req.query.channel_id;
    if (typeof channelId === "string") {
        const channel = await Channel.findOneBy({ id: channelId, guild_id: guildId });
        if (!channel) throw DiscordApiErrors.UNKNOWN_CHANNEL;
        (await getPermission(req.user_id, guildId, channel)).hasThrow("VIEW_CHANNEL");
    }
    const activities = req.query.surface === "1" ? await listAppChannelActivities(guildId) : [];
    res.json({ items: activities.map((activity) => ({ application: { ...activityApplication(activity), embedded_surfaces: [0, 1] }, status: { supported: true } })) });
});

export default router;
