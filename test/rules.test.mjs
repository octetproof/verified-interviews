// Who gets into the call: lib/rules.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate, policyText, precheckComputer } from '../lib/rules.mjs';

let device = 0;
const at = (country, confidence = 0.9, alarm = 'none') => ({
  country,
  confidence,
  alarm,
  deviceKey: `browser-${++device}`,
});
const US = { mode: 'allow', countries: ['US'] };
const NOT_IRAN = { mode: 'block', countries: ['IR'] };

test('both devices in the same allowed country pass', () => {
  assert.equal(evaluate(at('US'), at('US'), US).pass, true);
});

test('a device in another country fails', () => {
  assert.equal(evaluate(at('US'), at('GB'), US).reason, 'mismatch');
});

test('a country outside the allow list fails', () => {
  assert.equal(evaluate(at('GB'), at('GB'), US).reason, 'restricted');
});

test('a blocked country fails, and any other country passes', () => {
  assert.equal(evaluate(at('IR'), at('IR'), NOT_IRAN).reason, 'restricted');
  assert.equal(evaluate(at('GB'), at('GB'), NOT_IRAN).pass, true);
});

test('low confidence or no country fails', () => {
  assert.equal(evaluate(at('US', 0.3), at('US'), US).reason, 'low-confidence');
  assert.equal(evaluate(at(null), at('US'), US).reason, 'no-country');
});

test('a missing verdict fails', () => {
  assert.equal(evaluate(null, at('US'), US).reason, 'no-phone-verdict');
  assert.equal(evaluate(at('US'), null, US).reason, 'no-laptop-verdict');
});

test('a VPN is flagged but does not fail the check', () => {
  const r = evaluate(at('US', 0.9, 'medium'), at('US'), US);
  assert.equal(r.pass, true);
  assert.equal(r.vpn, true);
});

test('the computer alone is checked against the policy', () => {
  assert.equal(precheckComputer(at('US'), US).pass, true);
  assert.equal(precheckComputer(at('GB'), US).reason, 'restricted');
});

test('the policy reads as plain words', () => {
  assert.equal(policyText(US), 'Only from United States');
  assert.equal(policyText({ mode: 'block', countries: [] }), 'Anywhere');
  assert.equal(policyText({ mode: 'allow', countries: [] }), 'No countries allowed yet');
});

test('the same browser key on both devices fails; a missing key passes with a flag', () => {
  const laptop = at('US');
  assert.equal(evaluate(laptop, laptop, US).reason, 'same-browser');
  const missing = evaluate({ ...at('US'), deviceKey: undefined }, laptop, US);
  assert.equal(missing.pass, true);
  assert.equal(missing.twoBrowsersUnconfirmed, true);
  assert.equal(evaluate(at('US'), at('US'), US).twoBrowsersUnconfirmed, undefined);
  const lfa = evaluate({ ...at('US'), method: 'lfa', deviceKey: undefined }, laptop, US);
  assert.equal(lfa.pass, true);
  assert.equal(lfa.twoBrowsersUnconfirmed, undefined);
});

test('unknown country or malformed confidence stays indeterminate under a block list', () => {
  for (const v of [at('ZZ'), at('not a country'), at('GB', 'high'), at('GB', 2), at('GB', NaN)]) {
    assert.equal(evaluate(v, at('GB'), NOT_IRAN).pass, false);
    assert.equal(precheckComputer(v, NOT_IRAN).pass, false);
  }
});
