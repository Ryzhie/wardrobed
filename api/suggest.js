import { createApiHandler } from "../lib/http.mjs";
import { suggestOutfits } from "../lib/core.mjs";

export default createApiHandler((params) =>
  suggestOutfits({
    slot: params.slot,
    dayType: params.dayType ?? params["day-type"],
    weather: params.weather,
    limit: params.limit,
    laundry: params.laundry,
    packs: params.packs,
    detail: params.detail,
  }),
);
