import { Application, Channel, Member } from "@spacebar/database";
import { Config, getPermission } from "@spacebar/util";
import { ensureInteractionKeys, postSignedInteraction } from "../handlers/Application";

export async function moderationApplication(guildId: string, id: unknown) {
    if (!Config.get().externalRequests.thirdParty || typeof id !== "string" || !/^\d{1,20}$/.test(id)) return null;
    const [app, installed] = await Promise.all([
        Application.findOne({ where: { id }, select: { id: true, interactions_endpoint_url: true } }),
        Member.exists({ where: { guild_id: guildId, id, user: { bot: true } } }),
    ]);
    return installed && app?.interactions_endpoint_url ? app : null;
}

export async function applicationBlocksMessage(guildId: string, applicationId: string, ruleId: string, channel: Channel, userId: string, content: string, attachmentCount: number) {
    const app = await moderationApplication(guildId, applicationId);
    if (!app || app.id === userId) return false;
    const permissions = await getPermission(app.id, guildId, channel).catch(() => null);
    if (!permissions?.has("VIEW_CHANNEL") || !permissions.has("READ_MESSAGE_HISTORY") || !permissions.has("MANAGE_MESSAGES")) return false;
    try {
        const key = await ensureInteractionKeys(app.id);
        const response = await postSignedInteraction(
            app.interactions_endpoint_url!,
            key,
            {
                type: 8,
                version: 1,
                application_id: app.id,
                guild_id: guildId,
                channel_id: channel.id,
                data: { user_id: userId, rule_id: ruleId, content, attachment_count: attachmentCount },
            },
            undefined,
            app.id,
            { signal: AbortSignal.timeout(1500), timeoutMs: 1500, maxBytes: 4096 },
        );
        const result = response.ok ? ((await response.json()) as { action?: string } | null) : null;
        return result?.action === "block";
    } catch {
        return false;
    }
}
