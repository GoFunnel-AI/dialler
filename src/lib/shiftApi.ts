/**
 * The Power Dialer's two server calls: the campaigns a shift can run on, and a
 * fresh shift link (`api/dialer/campaigns.ts`, `api/dialer/shift.ts`).
 * Errors come back as `ServerApiError` (showable `message`, `code`, `about`).
 */

import { serverApi } from "./serverApi";

export interface ShiftCampaign {
  id: string;
  name: string;
  /** active | paused */
  status: string;
  dialMethod: string | null;
  /** Active and dials by itself: a shift can start here. */
  canShift: boolean;
  /** Why not, in plain words (null when it can). */
  why: string | null;
}

export interface ShiftLink {
  /** Load within 60 seconds; works once. */
  embedUrl: string;
  campaignId: string;
  expiresIn: number;
}

export async function loadShiftCampaigns(): Promise<ShiftCampaign[]> {
  const { campaigns } = await serverApi<{ campaigns: ShiftCampaign[] }>("/api/dialer/campaigns");
  return campaigns;
}

export function requestShiftLink(campaignId: string): Promise<ShiftLink> {
  return serverApi<ShiftLink>("/api/dialer/shift", { body: { campaignId } });
}
