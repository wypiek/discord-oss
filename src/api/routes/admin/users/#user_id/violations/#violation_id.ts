import { Request, Response, Router } from "express";
import { HTTPError } from "lambert-server/HTTPError";
import { route } from "@spacebar/api/middlewares";
import { getDatabase, UserViolation } from "@spacebar/database";
import { AdminViolationUpdateSchema, AppealStatusValue, ClassificationType } from "@spacebar/schemas";
import { assertCanActOnUser, resolveAppeal } from "@spacebar/api/util";
import type { EntityManager } from "typeorm";
import { describeStanding } from "./index";

const router = Router({ mergeParams: true });

async function changeAgeViolation(violation: UserViolation, change: (manager: EntityManager) => Promise<unknown>) {
    const { lockAgeRestriction, refreshAgeRestriction } = await import("@spacebar/api/util/utility/ageAppeals.js");
    await getDatabase()!.transaction(async (manager) => {
        const account = await lockAgeRestriction(manager, violation.user_id);
        await change(manager);
        if (account.age_restricted_until) await refreshAgeRestriction(manager, account.id);
    });
}

const findViolation = async (req: Request) => {
    if (req.params.user_id === req.user_id) throw new HTTPError("You can't change your own violations", 403);
    await assertCanActOnUser(req, req.params.user_id as string);
    return UserViolation.findOneOrFail({
        where: { id: req.params.violation_id as string, user_id: req.params.user_id as string },
    });
};

router.patch(
    "/",
    route({
        right: "MODERATE_USERS",
        spacebarOnly: true,
        requestBody: "AdminViolationUpdateSchema",
        description: "Resolve an appeal on a violation or change when it expires",
    }),
    async (req: Request, res: Response) => {
        const body = req.body as AdminViolationUpdateSchema;
        const violation = await findViolation(req);
        const changes: Partial<Pick<UserViolation, "appeal_status" | "expires_at">> = {};
        if (body.expires_at !== undefined) {
            const expires = new Date(body.expires_at);
            if (isNaN(expires.getTime())) throw new HTTPError("expires_at must be an ISO timestamp", 400);
            changes.expires_at = expires;
        }
        if (body.appeal_status !== undefined) {
            const resolved = body.appeal_status != null && (await resolveAppeal(violation, body.appeal_status === AppealStatusValue.CLASSIFICATION_INVALIDATED, req.user_id));
            if (!resolved) changes.appeal_status = body.appeal_status;
        }
        if (Object.keys(changes).length) {
            if (violation.classification_type === ClassificationType.UNDERAGE)
                await changeAgeViolation(violation, (manager) => manager.update(UserViolation, violation.id, changes));
            else await UserViolation.update(violation.id, changes);
        }
        res.json(await describeStanding(violation.user_id));
    },
);

router.delete("/", route({ right: "MODERATE_USERS", spacebarOnly: true, description: "Remove a violation entirely" }), async (req: Request, res: Response) => {
    const violation = await findViolation(req);
    if (violation.classification_type === ClassificationType.UNDERAGE) await changeAgeViolation(violation, (manager) => manager.delete(UserViolation, violation.id));
    else await UserViolation.delete({ id: violation.id });
    res.json(await describeStanding(violation.user_id));
});

export default router;
