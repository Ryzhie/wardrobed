import { createApiHandler } from "../lib/http.mjs";
import { planWeekRange } from "../lib/core.mjs";

export default createApiHandler((params) =>
  planWeekRange({
    weather: params.weather,
    days: params.days,
    start: params.start,
    laundry: params.laundry,
    packs: params.packs,
    detail: params.detail,
  }),
);
