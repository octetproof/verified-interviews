// Meet rooms: lib/google.mjs creates them restricted, so everyone except the recruiter asks to join.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { google } from '../lib/google.mjs';

const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));

/** Google's token and Meet endpoints, faked. `refuse` makes the first room request fail with that status. */
function fakeGoogle(refuse) {
  const rooms = [];
  globalThis.fetch = async (url, init = {}) => {
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (String(url).includes('oauth2')) return json({ access_token: 'at', expires_in: 3600 });
    if (String(url).endsWith('/spaces')) {
      const body = init.body ? JSON.parse(init.body) : {};
      rooms.push(body);
      if (refuse && rooms.length === 1) return json({ error: { message: 'not allowed' } }, refuse);
      return json({
        name: 'spaces/abc',
        meetingUri: 'https://meet.google.com/abc-defg-hij',
        meetingCode: 'abc-defg-hij',
      });
    }
    return json({}, 404);
  };
  return rooms;
}

const app = () =>
  google({
    store: { save() {} },
    publicUrl: 'https://interviews.example',
    client: { web: { client_id: 'id', client_secret: 'secret' } },
    redirectUri: 'https://interviews.example/auth/google/callback',
  });
const recruiter = { id: 'r', google: { refreshToken: 'rt' } };

test('a Meet room is created restricted', async () => {
  const rooms = fakeGoogle();
  const room = await app().for(recruiter).createRoom({ id: 'b' });
  assert.equal(rooms[0].config.accessType, 'RESTRICTED');
  assert.equal(room.restricted, true);
});

test("if Google refuses the setting, the room gets the account's default and says so", async () => {
  const rooms = fakeGoogle(403);
  const room = await app().for(recruiter).createRoom({ id: 'b' });
  assert.deepEqual(rooms[1], {});
  assert.equal(room.restricted, false);
});
