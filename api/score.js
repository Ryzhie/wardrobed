import { createApiHandler } from "../lib/http.mjs";
import { scoreOutfitSelection } from "../lib/core.mjs";

export default createApiHandler((params) =>
  scoreOutfitSelection({
    top: params.top,
    bottom: params.bottom,
    layers: params.layers ?? params.layer,
    accessory: params.accessory,
    inner: params.inner,
    slot: params.slot,
    dayType: params.dayType ?? params["day-type"],
    weather: params.weather,
    laundry: params.laundry,
    packs: params.packs,
    detail: params.detail,
  }),
);
