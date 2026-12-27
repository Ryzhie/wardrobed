import { createApiHandler } from "../lib/http.mjs";
import { engineInfo } from "../lib/core.mjs";

export default createApiHandler(() => ({
  name: "wardrobed-api",
  engine: engineInfo(),
  endpoints: {
    "GET /api/items": "List wardrobe items (?category=&clean=&laundry=&detail=)",
    "GET /api/suggest": "Suggest outfits (?slot=&dayType=&weather=&limit=&laundry=&packs=&detail=)",
    "GET /api/score": "Score a manual outfit (?top=&bottom=&layers=&accessory=&inner=&slot=&dayType=&weather=&laundry=&packs=&detail=)",
    "GET /api/explain": "Explain a manual outfit (same params as /api/score)",
    "GET /api/plan": "Plan upcoming days (?weather=&days=&start=&laundry=&packs=&detail=)",
  },
  notes: "All endpoints also accept POST with a JSON body. Read-only, deterministic, CORS enabled. packs is a comma-separated list of pack ids (uniform, smart, casual) or none; defaults to all packs enabled.",
}));
