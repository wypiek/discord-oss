import { route } from "@spacebar/api/middlewares";
import { AgeAppealStatus, authenticatedAgeAppeal, recordWalletAge } from "@spacebar/api/util/utility/ageAppeals";
import { beginGoogleWalletAge, googleWalletOrigin, verifyGoogleWalletAge } from "@spacebar/api/util/utility/googleWalletAge";
import { Router } from "express";
import { HTTPError } from "lambert-server";

const router = Router({ mergeParams: true });
const options = () => route({ authentication: "never", responses: { 200: {}, 400: {}, 404: {}, 503: {} } });

router.post("/start", options(), async (req, res) => {
    if (!googleWalletOrigin(req.get("origin"))) throw new HTTPError("Wallet age verification unavailable", 404);
    const state = await authenticatedAgeAppeal(req.body?.token);
    if (!state || state.status === AgeAppealStatus.RESOLVED || state.status === AgeAppealStatus.RESOLVED_RESTRICTED)
        throw new HTTPError("Wallet age verification unavailable", 404);
    const request = await beginGoogleWalletAge(state.violation.id).catch(() => {
        throw new HTTPError("Wallet age verification is unavailable right now", 503);
    });
    res.set("Cache-Control", "no-store").json(request);
});

router.post("/verify", options(), async (req, res) => {
    if (!googleWalletOrigin(req.get("origin"))) throw new HTTPError("Wallet age verification unavailable", 404);
    const state = await authenticatedAgeAppeal(req.body?.token);
    if (!state || state.status === AgeAppealStatus.RESOLVED || state.status === AgeAppealStatus.RESOLVED_RESTRICTED)
        throw new HTTPError("Wallet age verification unavailable", 404);
    const eligible = await verifyGoogleWalletAge(state.violation.id, req.body?.challenge, req.body?.credential).catch(() => {
        throw new HTTPError("Could not verify this digital ID. Start a new verification or request manual review.", 400);
    });
    if (!(await recordWalletAge(state.violation.user_id, state.violation.id, eligible))) throw new HTTPError("Age review has changed. Check its current status.", 400);
    const result = await authenticatedAgeAppeal(req.body.token);
    res.set("Cache-Control", "no-store").json({ status: result?.status });
});

export default router;
