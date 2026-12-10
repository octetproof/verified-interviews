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
const MIN_CONFIDENCE = process.env.MIN_CONFIDENCE && envConfidence >= 0 && envConfidence <= 1 ? envConfidence : 0.6;
/** Octet flagged this device's connection as a VPN or proxy. Shown to the recruiter; it doesn't fail the check. */
const vpnFlagged = (v) => Boolean(v?.alarm && v.alarm !== 'none');

// Every country a recruiter can pick, by name: ISO 3166 codes the runtime can name, minus groupings, reserved and
// retired codes.
const NOT_COUNTRIES = new Set(
  'AC CP CQ DG EA EU EZ IC QO TA UN XA XB ZZ AN BU CS DD DY FX HV NH NT RH SU TP VD YD YU ZR'.split(' '),
);
export const COUNTRIES = (() => {
  const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const out = [];
  for (let a = 65; a < 91; a++)
    for (let b = 65; b < 91; b++) {
      const code = String.fromCharCode(a, b);
      if (NOT_COUNTRIES.has(code)) continue;
      let name;
      try {
        name = names.of(code);
      } catch {
        continue;
      }
      if (name && name !== code) out.push([code, name]);
    }
  return out.sort((x, y) => x[1].localeCompare(y[1]));
})();

const validCountries = new Set(COUNTRIES.map(([code]) => code));
const confident = (v) => Number.isFinite(v.confidence) && v.confidence >= MIN_CONFIDENCE && v.confidence <= 1;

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
  if (!phone)
    return fail('no-phone-verdict', "The check on your phone didn't finish. Scan the new code and try again.");
  if (!laptop)
    return fail('no-laptop-verdict', "The check on this computer didn't finish. Reload this page and try again.");
  for (const [device, v] of [
    ['phone', phone],
    ['computer', laptop],
  ]) {
    if (!validCountries.has(v.country))
      return fail('no-country', `We couldn't tell where your ${device} is. Try again.`);
    if (!confident(v)) {
      return fail('low-confidence', `We couldn't confirm where your ${device} is with enough confidence. Try again.`);
    }
  }
  // Octet Browser gives each browser its own device key. The same key on both means the phone step ran in the
  // computer's browser. Octet doesn't always return a key; then the recruiter sees a flag instead of a refusal.
  const browserPhone = phone.method !== 'lfa';
  if (browserPhone && phone.deviceKey && phone.deviceKey === laptop.deviceKey)
    return fail('same-browser', 'Scan the code with your phone, then try again.');
  const unconfirmed = browserPhone && !(phone.deviceKey && laptop.deviceKey);
  if (phone.country !== laptop.country) {
    return fail('mismatch', "Your phone and this computer don't appear to be in the same country.");
  }
  const listed = policy.countries.includes(phone.country);
  if (policy.mode === 'allow' ? !listed : listed) {
    return fail('restricted', "You can't join this interview from the country you're in.");
  }
  return {
    pass: true,
    reason: 'ok',
    detail: 'Verified',
    vpn: vpnFlagged(phone) || vpnFlagged(laptop),
    ...(unconfirmed ? { twoBrowsersUnconfirmed: true } : {}),
  };
}

/**
 * The computer alone, before the phone check (LFA mode: the phone then has to prove the computer's country with the
 * Octet Location app).
 */
export function precheckComputer(laptop, policy = DEFAULT_POLICY) {
  const fail = (reason, detail) => ({ pass: false, reason, detail });
  if (!laptop)
    return fail('no-laptop-verdict', "The check on this computer didn't finish. Reload this page and try again.");
  if (!validCountries.has(laptop.country))
    return fail('no-country', "We couldn't tell where this computer is. Try again.");
  if (!confident(laptop))
    return fail('low-confidence', "We couldn't confirm where this computer is with enough confidence. Try again.");
  const listed = policy.countries.includes(laptop.country);
  if (policy.mode === 'allow' ? !listed : listed)
    return fail('restricted', "You can't join this interview from the country this computer is in.");
  return { pass: true, reason: 'ok', detail: 'Computer verified' };
}
