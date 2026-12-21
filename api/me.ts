/** GET /api/me — the signed-in person's CRM profile (name, role, whether they have a dialer seat). */

import { requireUser } from "../server/auth.js";
import { handle, json } from "../server/http.js";

export const GET = handle(async (request) => {
  const user = await requireUser(request);
  return json({
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    hasDialer: Boolean(user.dialerAgent),
  });
});
