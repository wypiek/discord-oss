import { route } from "@spacebar/api/middlewares";
import { auditLogReason } from "@spacebar/api/util/utility/fieldCaps";
import { authorizeMemberRoleChanges } from "@spacebar/api/util/utility/memberRoleAuthorization";
import { AuditLog, getDatabase, Guild, Member } from "@spacebar/database";
import { AuditLogEvents } from "@spacebar/schemas";
import { Config, DiscordApiErrors, emitEvent, FieldErrors } from "@spacebar/util";
import { Router } from "express";
import { In } from "typeorm";

const router = Router({ mergeParams: true });

function ids(value: unknown, field: string, limit: number): string[] {
    if (!Array.isArray(value) || !value.length || value.length > limit || value.some((id) => typeof id !== "string" || !/^\d{1,20}$/.test(id)))
        throw FieldErrors({ [field]: { code: "BASE_TYPE_BAD_LENGTH", message: `Provide between 1 and ${limit} IDs.` } });
    return [...new Set(value)];
}

router.post("/", route({ permission: "MANAGE_ROLES", responses: { 200: {}, 400: {}, 403: {} } }), async (req, res) => {
    const guild_id = req.params.guild_id as string;
    const userIds = ids(req.body?.user_ids, "user_ids", Config.get().limits.guild.maxBulkBanUsers);
    const roleIds = ids(req.body?.role_ids, "role_ids", 250);
    const action = req.body?.action;
    if (action !== "add" && action !== "remove") throw FieldErrors({ action: { code: "BASE_TYPE_CHOICES", message: "Choose add or remove." } });
    if (roleIds.includes(guild_id)) throw DiscordApiErrors.MISSING_PERMISSIONS;
    const reason = auditLogReason(req.headers["x-audit-log-reason"]);
    const roles = (await authorizeMemberRoleChanges(req.user_id, guild_id, [], roleIds)).filter((role) => role.id !== guild_id);
    const guild = await Guild.findOneOrFail({ where: { id: guild_id }, select: { id: true, owner_id: true } });
    const db = getDatabase()!;
    const { applied, unchanged_user_ids, failed } = await db.transaction(async (manager) => {
        const members = manager.getRepository(Member);
        if (db.options.type === "postgres") {
            await members
                .createQueryBuilder("m")
                .select("m.index")
                .where({ guild_id, id: In([...userIds, req.user_id]) })
                .orderBy("m.index")
                .setLock("pessimistic_write")
                .getMany();
        }
        const byId = new Map(
            (await members.find({ where: { guild_id, id: In([...userIds, req.user_id]) }, relations: { roles: true, user: true } })).map((member) => [member.id, member]),
        );
        const highest = (member?: Member) => Math.max(0, ...(member?.roles ?? []).map((role) => role.position));
        const actorHighest = highest(byId.get(req.user_id));
        if (guild.owner_id !== req.user_id && roles.some((role) => role.position >= actorHighest)) throw DiscordApiErrors.MISSING_PERMISSIONS;
        const applied: { member: Member; changed: typeof roles }[] = [];
        const unchanged_user_ids: string[] = [];
        const failed: { user_id: string; reason: string }[] = [];
        for (const id of userIds) {
            const member = byId.get(id);
            if (!member || (guild.owner_id !== req.user_id && id !== req.user_id && (id === guild.owner_id || highest(member) >= actorHighest))) {
                failed.push({ user_id: id, reason: member ? "MISSING_PERMISSIONS" : "UNKNOWN_MEMBER" });
                continue;
            }
            const held = new Set(member.roles.map((role) => role.id));
            const changed = roles.filter((role) => held.has(role.id) === (action === "remove"));
            if (!changed.length) {
                unchanged_user_ids.push(id);
                continue;
            }
            const relation = manager.createQueryBuilder().relation(Member, "roles").of(member.index);
            const changedIds = changed.map((role) => role.id);
            if (action === "add") {
                await manager
                    .createQueryBuilder()
                    .insert()
                    .into("member_roles")
                    .values(changedIds.map((role_id) => ({ index: member.index, role_id })))
                    .orIgnore()
                    .execute();
                member.roles.push(...changed);
            } else {
                await relation.remove(changedIds);
                member.roles = member.roles.filter((role) => !changedIds.includes(role.id));
            }
            applied.push({ member, changed });
        }
        return { applied, unchanged_user_ids, failed };
    });
    await Promise.all(
        applied.map(async ({ member, changed }) => {
            await AuditLog.log({
                guild_id,
                user_id: req.user_id,
                action_type: AuditLogEvents.MEMBER_ROLE_UPDATE,
                target_id: member.id,
                changes: [{ key: action === "add" ? "$add" : "$remove", new_value: changed.map(({ id, name }) => ({ id, name })) }] as unknown as AuditLog["changes"],
                reason,
            });
            await emitEvent({
                event: "GUILD_MEMBER_UPDATE",
                guild_id,
                data: { ...member.toPublicMember(), guild_id, user: member.user.toPublicUser(), roles: member.roles.map((role) => role.id).filter((id) => id !== guild_id) },
            });
        }),
    );
    res.json({ applied_user_ids: applied.map(({ member }) => member.id), unchanged_user_ids, failed });
});

export default router;
