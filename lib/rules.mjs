// When a join passes: both devices checked by Octet, both in the same allowed country, both confident. A VPN or proxy
// doesn't fail it: Octet's flag is kept with the check and shown to the recruiter (see vpnFlagged).
// Which countries may join: only the listed ones ("allow"), or any except the listed ones ("block").
export const DEFAULT_POLICY = { mode: 'allow', countries: ['US'] };
export const SANCTIONED = ['CU', 'IR', 'KP', 'SY'];
export const policyText = (p) => {
  const names = p.countries.map(countryName).join(', ');
  if (p.mode === 'allow') return names ? `Only from ${names}` : 'No countries allowed yet';
  return names ? `Anywhere except ${names}` : 'Anywhere';
};
// The confidence (0 to 1) Octet must give a device's country for the check to pass. The recruiter sees each device's
// confidence on the receipt. MIN_CONFIDENCE in the server's settings overrides it.
const envConfidence = Number(process.env.MIN_CONFIDENCE);
export const MIN_CONFIDENCE = envConfidence >= 0 && envConfidence <= 1 && process.env.MIN_CONFIDENCE !== '' && process.env.MIN_CONFIDENCE !== undefined ? envConfidence : 0.6;
/** Octet flagged this device's connection as a VPN or proxy. Shown to the recruiter; it doesn't fail the check. */
export const vpnFlagged = (v) => Boolean(v?.alarm && v.alarm !== 'none');

const names = new Intl.DisplayNames(['en'], { type: 'region' });
export const countryName = (cc) => {
  try {
    return cc ? names.of(cc) : 'Unknown';
  } catch {
    return cc;
  }
};

/**
 * @param phone, laptop  { country, confidence, alarm } or null when Octet returned no verdict
 * @returns { pass, reason, detail }  reason = a short code; detail = words for the candidate
 */
export function evaluate(phone, laptop, policy = DEFAULT_POLICY) {
  const fail = (reason, detail) => ({ pass: false, reason, detail });
  if (!phone) return fail('no-phone-verdict', "The check on your phone didn't finish. Scan the new code and try again.");
  if (!laptop) return fail('no-laptop-verdict', "The check on this computer didn't finish. Reload this page and try again.");
  for (const [device, v] of [['phone', phone], ['computer', laptop]]) {
    if (!v.country) return fail('no-country', `We couldn't tell where your ${device} is. Try again.`);
    if ((v.confidence ?? 0) < MIN_CONFIDENCE) {
      return fail('low-confidence', `We couldn't confirm where your ${device} is with enough confidence. Try again.`);
    }
  }
  if (phone.country !== laptop.country) {
    return fail('mismatch', "Your phone and this computer don't appear to be in the same country.");
  }
  const listed = policy.countries.includes(phone.country);
  if (policy.mode === 'allow' ? !listed : listed) {
    return fail('restricted', "Your location isn't one this interview can be joined from.");
  }
  return { pass: true, reason: 'ok', detail: 'Verified', vpn: vpnFlagged(phone) || vpnFlagged(laptop) };
}

/**
 * The computer alone, before the phone check (LFA mode: the phone then has to prove the computer's country with the
 * Octet Location app).
 */
export function precheckComputer(laptop, policy = DEFAULT_POLICY) {
  const fail = (reason, detail) => ({ pass: false, reason, detail });
  if (!laptop) return fail('no-laptop-verdict', "The check on this computer didn't finish. Reload this page and try again.");
  if (!laptop.country) return fail('no-country', "We couldn't tell where this computer is. Try again.");
  if ((laptop.confidence ?? 0) < MIN_CONFIDENCE) return fail('low-confidence', "We couldn't confirm where this computer is with enough confidence. Try again.");
  const listed = policy.countries.includes(laptop.country);
  if (policy.mode === 'allow' ? !listed : listed) return fail('restricted', "This computer's location isn't one this interview can be joined from.");
  return { pass: true, reason: 'ok', detail: 'Computer verified' };
}
