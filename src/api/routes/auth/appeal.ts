import bcrypt from "bcrypt";
import { Request, Response, Router } from "express";
import {
    APPEAL_MESSAGE_LIMIT,
    appealState,
    assertLoginNotLocked,
    clearFailedLogins,
    guardedMfaAttempt,
    loginMfaResponse,
    MfaInvalidCode,
    MfaInvalidTicket,
    publicAppealState,
    readTicket,
    recordFailedLogin,
    signTicket,
    submitAppeal,
    verifyMfaMethod,
} from "@spacebar/api/util";
import { route } from "@spacebar/api/middlewares";
import { User } from "@spacebar/database";
import { FieldErrors } from "@spacebar/util";
import { AutomodAppealSchema } from "@spacebar/schemas";

const router: Router = Router({ mergeParams: true });

router.post(
    "/",
    route({
        requestBody: "AutomodAppealSchema",
        authentication: "never",
        spacebarOnly: true,
        description:
            "For an account that can't sign in because it is suspended, held for review or disabled. With the account's login and password it returns why, and with `message` it sends one appeal for the current restriction to the moderators' queue.",
    }),
    async (req: Request, res: Response) => {
        const { login, password, message, ticket, method, code, appeal_ticket } = req.body as AutomodAppealSchema;
        const invalid = () =>
            FieldErrors({
                login: { message: req.t("auth:login.INVALID_LOGIN"), code: "INVALID_LOGIN" },
                password: { message: req.t("auth:login.INVALID_LOGIN"), code: "INVALID_LOGIN" },
            });
        const user = await User.findOne({
            where: User.loginWhere(login),
            select: {
                id: true,
                data: true,
                username: true,
                join_status: true,
                suspended_until: true,
                age_restricted_until: true,
                disabled: true,
                flags: true,
                account_standing: true,
                mfa_enabled: true,
                totp_secret: true,
            },
        });
        if (!user) throw invalid();
        await assertLoginNotLocked(user.id, req.ip);
        if (!(await bcrypt.compare(password, user.data.hash || ""))) {
            await recordFailedLogin(user.id, req.ip);
            throw invalid();
        }
        await clearFailedLogins(user.id, req.ip);

        if (readTicket(appeal_ticket, "appeal")?.uid !== user.id) {
            if (ticket) {
                const mfaTicket = readTicket<{ typ: string; uid?: string; appeal?: string }>(ticket, "login");
                if (!mfaTicket?.uid || mfaTicket.appeal !== user.id) throw MfaInvalidTicket();
                if (!(await guardedMfaAttempt(ticket, () => verifyMfaMethod(user.id, method ?? "totp", code, mfaTicket)))) throw MfaInvalidCode();
            } else {
                const mfa = await loginMfaResponse(req, user, { appeal: user.id });
                if (mfa) return res.json({ mfa: true, ticket: mfa.ticket, totp: mfa.totp, backup: mfa.backup, webauthn: mfa.webauthn });
            }
        }
        const { ageAppealState } = await import("@spacebar/api/util/utility/ageAppeals.js");
        const ageAppeal = await ageAppealState(user);
        const walletAvailable = ageAppeal && (await import("@spacebar/api/util/utility/googleWalletAge.js")).googleWalletAvailable();
        const verified = {
            appeal_ticket: signTicket({ typ: "appeal", uid: user.id }, 30 * 60),
            ...(ageAppeal && { age_appeal_status: ageAppeal.status, age_wallet_available: walletAvailable, age_manual_available: ageAppeal.violation.appeal_status == null }),
        };

        const text = message?.trim();
        if (message !== undefined && !text) throw FieldErrors({ message: { code: "BASE_TYPE_REQUIRED", message: "Write a message for the moderators." } });
        if (!text) {
            const state = publicAppealState(await appealState(user));
            if (!state.restricted && user.age_restricted_until && user.age_restricted_until > new Date())
                return res.json({ ...state, restricted: true, restriction: "suspended", reason: "This account has an active minimum age violation.", ...verified });
            return res.json({ ...state, ...verified });
        }
        const { state, created } = await submitAppeal(user, text);
        if (state.restricted && !created && state.appeal && state.appeal.message !== text.slice(0, APPEAL_MESSAGE_LIMIT))
            throw FieldErrors({ message: { code: "APPEAL_ALREADY_SENT", message: "You already sent an appeal for this. A moderator will look at it." } });
        res.status(created ? 201 : 200).json({ ...publicAppealState(state), ...verified });
    },
);

export default router;
