import { getDatabase, User, UserViolation } from "@spacebar/database";
import { AppealStatusValue, ClassificationType } from "@spacebar/schemas";
import { isSignInBlocked } from "@spacebar/util";
import { isActiveViolation } from "./accountStanding";
import { readTicket } from "./mfa";
import type { EntityManager } from "typeorm";

export const AgeAppealStatus = {
    PENDING: 1,
    RESOLVED: 2,
    RESOLVED_RESTRICTED: 3,
    UPHELD: 4,
    MANUAL_REVIEW_AVAILABLE: 5,
} as const;

type AgeAppealSubject = Pick<User, "id" | "disabled" | "account_standing" | "suspended_until" | "join_status" | "age_restricted_until">;

export const isAgeViolation = (violation: Pick<UserViolation, "classification_type">) => violation.classification_type === ClassificationType.UNDERAGE;

export async function lockAgeRestriction(manager: EntityManager, userId: string) {
    return manager.findOneOrFail(User, {
        where: { id: userId },
        select: { id: true, age_restricted_until: true },
        ...(manager.connection.options.type === "postgres" && { lock: { mode: "pessimistic_write" } }),
    });
}

export async function refreshAgeRestriction(manager: EntityManager, userId: string) {
    const violations = await manager.find(UserViolation, {
        where: { user_id: userId, classification_type: ClassificationType.UNDERAGE },
        order: { expires_at: "DESC" },
    });
    await manager.update(User, userId, { age_restricted_until: violations.find((violation) => isActiveViolation(violation))?.expires_at ?? null });
}

export async function recordWalletAge(userId: string, violationId: string, eligible: boolean) {
    return getDatabase()!.transaction(async (manager) => {
        const user = await lockAgeRestriction(manager, userId);
        const violations = await manager.find(UserViolation, {
            where: { user_id: userId, classification_type: ClassificationType.UNDERAGE },
            order: { created_at: "DESC", id: "DESC" },
        });
        const review = violations[0];
        if (review?.id !== violationId || !isActiveViolation(review)) return false;
        if (eligible) {
            await manager.update(
                UserViolation,
                violations.filter((violation) => isActiveViolation(violation)).map(({ id }) => id),
                { appeal_status: AppealStatusValue.CLASSIFICATION_INVALIDATED, wallet_age_underage: false },
            );
            if (user.age_restricted_until) await refreshAgeRestriction(manager, userId);
        } else await manager.update(UserViolation, review.id, { wallet_age_underage: true });
        return true;
    });
}

export async function ageAppealState(user: AgeAppealSubject) {
    const violation = await UserViolation.findOne({ where: { user_id: user.id, classification_type: ClassificationType.UNDERAGE }, order: { created_at: "DESC", id: "DESC" } });
    if (!violation) return null;
    if (violation.appeal_status === AppealStatusValue.CLASSIFICATION_INVALIDATED)
        return { violation, status: isSignInBlocked(user) ? AgeAppealStatus.RESOLVED_RESTRICTED : AgeAppealStatus.RESOLVED };
    if (!isSignInBlocked(user) || !isActiveViolation(violation)) return null;
    const status =
        violation.appeal_status === AppealStatusValue.REVIEW_PENDING
            ? AgeAppealStatus.PENDING
            : violation.wallet_age_underage || violation.appeal_status === AppealStatusValue.CLASSIFICATION_UPHELD
              ? AgeAppealStatus.UPHELD
              : AgeAppealStatus.MANUAL_REVIEW_AVAILABLE;
    return { violation, status };
}

export async function authenticatedAgeAppeal(token: unknown) {
    const ticket = readTicket(token, "appeal");
    if (!ticket?.uid) return null;
    const user = await User.findOne({
        where: { id: ticket.uid },
        select: { id: true, disabled: true, account_standing: true, suspended_until: true, join_status: true, age_restricted_until: true },
    });
    return user && ageAppealState(user);
}
