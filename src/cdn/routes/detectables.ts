import { Request, Response, Router } from "express";
import { minimalDetectables } from "@spacebar/api/util/utility/games";

const router = Router({ mergeParams: true });

router.get(["/games-v1.json", "/non-games-v1.json"], async (req: Request, res: Response) => {
    const games = await minimalDetectables(req.path === "/games-v1.json" ? "games" : "non-games");
    res.set("Cache-Control", "public, max-age=300").json(games);
});

export default router;
