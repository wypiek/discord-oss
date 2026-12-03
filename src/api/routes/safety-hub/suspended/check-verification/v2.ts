import { route } from "@spacebar/api/middlewares";
import { authenticatedAgeAppeal } from "@spacebar/api/util/utility/ageAppeals";
import { Router } from "express";
import { HTTPError } from "lambert-server";

const router = Router({ mergeParams: true });

router.post("/", route({ authentication: "never", responses: { 200: {}, 404: {} } }), async (req, res) => {
    const state = await authenticatedAgeAppeal(req.body?.token);
    if (!state) throw new HTTPError("Age review unavailable", 404);
    res.set("Cache-Control", "no-store").json({ status: state.status });
});

export default router;
