import { createApiHandler } from "../lib/http.mjs";
import { listItems } from "../lib/core.mjs";

export default createApiHandler((params) =>
  listItems({
    category: params.category,
    clean: params.clean,
    laundry: params.laundry,
    detail: params.detail,
  }),
);
