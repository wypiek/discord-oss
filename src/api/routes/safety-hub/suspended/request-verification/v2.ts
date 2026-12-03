import { route } from "@spacebar/api/middlewares";
import { AgeAppealStatus, authenticatedAgeAppeal } from "@spacebar/api/util/utility/ageAppeals";
import { requestAppeal } from "@spacebar/api/util/utility/safetyNotices";
import { FieldErrors } from "@spacebar/util";
import { Router } from "express";
import { HTTPError } from "lambert-server";

const router = Router({ mergeParams: true });

router.post("/", route({ authentication: "never", responses: { 200: {}, 404: {} } }), async (req, res) => {
    const state = await authenticatedAgeAppeal(req.body?.token);
    if (!state) throw new HTTPError("Age review unavailable", 404);
    if (state.status === AgeAppealStatus.MANUAL_REVIEW_AVAILABLE || (state.status === AgeAppealStatus.UPHELD && state.violation.appeal_status == null)) {
        const input = typeof req.body?.user_input === "string" ? req.body.user_input.trim() : "";
        if (!input || input.length > 1000) throw FieldErrors({ user_input: { code: "BASE_TYPE_BAD_LENGTH", message: "Enter 1 to 1000 characters." } });
        const requested = await requestAppeal(state.violation, null, input);
        const status = requested ? AgeAppealStatus.PENDING : (await authenticatedAgeAppeal(req.body.token))?.status;
        if (!status) throw new HTTPError("Age review unavailable", 404);
        res.set("Cache-Control", "no-store").json({ status });
    } else res.set("Cache-Control", "no-store").json({ status: state.status });
});

export default router;
