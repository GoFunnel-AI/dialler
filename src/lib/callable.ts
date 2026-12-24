/**
 * Can the GoFunnel dialer call this number, and if not, why? One place, used
 * by the lead page, the lead lists, the dial bar and the server.
 *
 * The rules are GoFunnel's own, copied so the CRM can say "can't be dialed"
 * BEFORE anyone presses Call (owner, 2026-12-24: most new leads have numbers
 * abroad, and setters were dialing them only to be refused). In GoFunnel:
 *
 * - the 10-digit rule: `lib/dialer/dial-target.ts` (`normaliseDialTarget`);
 * - Do Not Call first, then the number: `lib/api/dialer/call-intent.ts`
 *   (`dialTargetRefusal`) and `lib/dialer/cohort/suppression.ts` (lists);
 * - the number: `lib/dialer/hand-dial-refusal.ts` (`numberRefusal`): outside
 *   the US and Canada (`lib/utils/phone/dialable-region.ts`, Caribbean codes in
 *   `lib/utils/phone/nanp-area-codes.ts`), premium rate (900 / NXX-976), then
 *   toll-free, US territory and not-a-real-number
 *   (`lib/utils/phone/carrier-dialable.ts`, libphonenumber's full metadata).
 *
 * The CRM stores the Do Not Call flag on the lead (it pushes those phones to the
 * dialer's DNC list), so `lead.dnc` stands in for GoFunnel's DNC read. Calling
 * hours are left out: they depend on the time of day and the campaign, and the
 * dialer still enforces them.
 *
 * One deliberate difference: a number written with a "+" (or "00") and a
 * country code other than 1 (+44 …, +20 …) reads as "outside the US and
 * Canada" here; the dialer would call it "not a 10-digit number" (or, for a
 * 10-digit one like +49 30 123456, judge it as a US number). Both refuse it;
 * this one says why.
 */

import { isValidPhoneNumber, type MetadataJson } from "libphonenumber-js/core";
import maxMetadata from "libphonenumber-js/max/metadata";

/** Why a number can't be dialed. Codes match the dialer API's `suppressed` reasons where it has one. */
export type UncallableCode =
  | "no_phone"
  | "do_not_call"
  | "not_a_number"
  | "outside_region"
  | "premium"
  | "toll_free"
  | "us_territory"
  | "not_a_real_number";

export interface Uncallable {
  code: UncallableCode;
  /** Short, for a pill: "Can't be dialed: <label>". */
  label: string;
  /** One or two plain sentences, for a tooltip or the dial bar. */
  message: string;
}

/** The 10 digits the dialer takes (an 11-digit number starting with 1 loses the 1), or null. GoFunnel's `normaliseDialTarget`. */
export function national10(phone: unknown): string | null {
  const digits = typeof phone === "string" ? phone.replace(/\D/g, "") : "";
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return national.length === 10 ? national : null;
}

/** 10 digits with area code and exchange not starting with 0 or 1 (the shape the CRM's server sends), or null. */
export function nanpPhone10(phone: unknown): string | null {
  const national = national10(phone);
  return national && /^[2-9]\d{2}[2-9]\d{6}$/.test(national) ? national : null;
}

/** +1 area codes that belong to other countries (GoFunnel `nanp-area-codes.ts`, OTHER_NANP_COUNTRY). */
export const OTHER_NANP_COUNTRY: Readonly<Record<string, string>> = {
  "242": "the Bahamas",
  "246": "Barbados",
  "264": "Anguilla",
  "268": "Antigua and Barbuda",
  "284": "the British Virgin Islands",
  "345": "the Cayman Islands",
  "441": "Bermuda",
  "473": "Grenada",
  "649": "the Turks and Caicos Islands",
  "658": "Jamaica",
  "664": "Montserrat",
  "721": "Sint Maarten",
  "758": "Saint Lucia",
  "767": "Dominica",
  "784": "Saint Vincent and the Grenadines",
  "809": "the Dominican Republic",
  "829": "the Dominican Republic",
  "849": "the Dominican Republic",
  "868": "Trinidad and Tobago",
  "869": "Saint Kitts and Nevis",
  "876": "Jamaica",
};

/** Toll-free, premium and other service codes (GoFunnel `nanp-area-codes.ts`, NON_GEOGRAPHIC_AREA_CODES). */
const NON_GEOGRAPHIC = new Set(
  [
    800, 822, 833, 844, 855, 866, 877, 880, 881, 882, 883, 884, 885, 886, 887, 888, 889, 900, 456, 500, 521, 522, 523,
    524, 525, 526, 527, 528, 529, 532, 533, 535, 538, 542, 543, 544, 545, 546, 547, 549, 550, 552, 553, 554, 556, 566,
    569, 577, 578, 588, 700, 710,
  ].map(String),
);

/** Puerto Rico, the US Virgin Islands, Guam, the Northern Mariana Islands, American Samoa (GoFunnel US_TERRITORY_AREA_CODES). */
const US_TERRITORY = new Set(["787", "939", "340", "671", "670", "684"]);

const METADATA = maxMetadata as unknown as MetadataJson;

const OUTSIDE: Uncallable = {
  code: "outside_region",
  label: "number outside the US and Canada",
  message: "This number is outside the US and Canada. The dialer only calls numbers there.",
};

/**
 * Why the dialer would refuse this number, or null when it can call it.
 * `lead.dnc` (the CRM's Do Not Call flag) is checked first, as the dialer does.
 */
export function callableReason(phone: string | null | undefined, lead?: { dnc?: boolean } | null): Uncallable | null {
  const raw = (phone ?? "").trim();
  if (!raw) return { code: "no_phone", label: "no phone number", message: "There's no phone number on file." };
  if (lead?.dnc === true) {
    return { code: "do_not_call", label: "on the Do Not Call list", message: "This lead is on the Do Not Call list." };
  }
  // "+44 …" / "0044 …": a country code other than 1, whatever its length.
  if (/^(\+|00)\s*[2-9]/.test(raw)) return OUTSIDE;
  const national = national10(raw);
  if (!national) {
    return {
      code: "not_a_number",
      label: "not a full phone number",
      message: "This isn't a 10-digit US or Canadian number. Check it for a typo or a missing digit.",
    };
  }
  const area = national.slice(0, 3);
  const areaText = `(${area})`;
  // Region: a 2-9 area code that isn't another country's (dialable-region.ts).
  if (!/^[2-9]/.test(area)) return OUTSIDE;
  const country = OTHER_NANP_COUNTRY[area];
  if (country) {
    return {
      code: "outside_region",
      label: `number in ${country}, outside the US and Canada`,
      message: `${areaText} is the area code for ${country}. The dialer only calls numbers in the US and Canada.`,
    };
  }
  if (area === "900" || national.slice(3, 6) === "976") {
    return {
      code: "premium",
      label: "premium-rate number",
      message: "This is a premium-rate number (900 or 976). The dialer does not call those.",
    };
  }
  if (NON_GEOGRAPHIC.has(area)) {
    return {
      code: "toll_free",
      label: "toll-free number",
      message: `${areaText} is a toll-free or service area code. Calls to it can't be connected: ask the lead for their own number.`,
    };
  }
  if (US_TERRITORY.has(area)) {
    return {
      code: "us_territory",
      label: "number in a US territory",
      message: `${areaText} is in a US territory (Puerto Rico, the Virgin Islands, Guam, the Northern Mariana Islands or American Samoa). Calls there can't be connected.`,
    };
  }
  const e164 = `+1${national}`;
  if (!isValidPhoneNumber(e164, "US", METADATA) && !isValidPhoneNumber(e164, "CA", METADATA)) {
    return {
      code: "not_a_real_number",
      label: "not a real phone number",
      message: `This isn't a working phone number: ${areaText} ${national.slice(3, 6)} does not exist. Check the number for a typo.`,
    };
  }
  return null;
}

/** "Can't be dialed: number outside the US and Canada". */
export function uncallableText(reason: Uncallable): string {
  return `Can't be dialed: ${reason.label}`;
}
