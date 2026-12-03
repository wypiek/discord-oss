import { EmbeddedActivity, Member } from "@spacebar/database";
import { FieldErrors } from "@spacebar/util";
import { In } from "typeorm";
import { APPLICATION_EMBEDDED, APPLICATION_EMBEDDED_RELEASED } from "./index";

const supportsAppChannel = (activity: EmbeddedActivity) =>
    Boolean(activity.application.flags & APPLICATION_EMBEDDED) && Boolean(activity.on_shelf || activity.application.flags & APPLICATION_EMBEDDED_RELEASED);

export async function listAppChannelActivities(guildId: string) {
    const bots = await Member.find({ where: { guild_id: guildId, user: { bot: true } }, select: { id: true } });
    return (await EmbeddedActivity.find({ where: { application_id: In(bots.map((bot) => bot.id)) }, relations: { application: { bot: true } } })).filter(supportsAppChannel);
}

export async function assertAppChannelActivity(guildId: string, appId?: string | null) {
    if (appId && /^\d{1,20}$/.test(appId)) {
        const [activity, installed] = await Promise.all([
            EmbeddedActivity.findOne({ where: { application_id: appId }, relations: { application: true } }),
            Member.exists({ where: { guild_id: guildId, id: appId, user: { bot: true } } }),
        ]);
        if (installed && activity && supportsAppChannel(activity)) return;
    }
    throw FieldErrors({ application_id: { code: "BASE_TYPE_CHOICES", message: "Choose an installed app with a published activity." } });
}
