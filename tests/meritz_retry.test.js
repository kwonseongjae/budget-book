// 접속이 잠깐 끊겨도 갱신 전체가 '오류'가 되지 않게: 재시도 + 실패한 칸만 오류 (2026-12-23)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const NET = '사용할 수 없는 주소: https://example.invalid';
const TOKEN_OK = '{"access_token":"T2","expires_in":86400}';

// fail(url, 그 url의 몇 번째 호출인지) → true면 접속 예외. step: 호출마다 흐르는 시간(ms)
function load({ fail = () => false, saved = true, step = 0, reply = {} } = {}) {
  const calls = [];
  let now = 1000000;
  const props = { MERITZ_APP_KEY: 'k', MERITZ_APP_SECRET: 's', MERITZ_MAC: 'm' };
  if (saved) Object.assign(props, { MERITZ_TOKEN: 'T1', MERITZ_TOKEN_EXP: '9999999999999' });
  class FakeDate extends Date { static now() { return now; } }
  const ctx = vm.createContext({
    Date: FakeDate,
    Utilities: { sleep: (ms) => { now += ms; } },
    PropertiesService: { getUserProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    UrlFetchApp: { fetch: (url) => {
      calls.push(url);
      now += step;
      if (fail(url, calls.filter((u) => u === url).length)) throw new Error(NET);
      const body = url.endsWith('/oauth2/token') ? TOKEN_OK : (reply[url] || '{"rsp_cd":"5820","rsp_msg":"없음"}');
      return { getContentText: () => body };
    } },
  });
  for (const f of ['logic.gs', 'meritz_logic.gs', 'kis_logic.gs', 'meritz.gs']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', f), 'utf8'), ctx);
  }
  const out = {};
  ctx.writeResults_ = (ss, res) => { out.res = res; };
  ctx.writeAllStatus_ = (ss, r) => { out.all = r; };
  const url = (name) => ctx.MERITZ_BASE + ctx.MERITZ_PATHS[name];
  return { ctx, calls, out, url, tokenCalls: () => calls.filter((u) => u.endsWith('/oauth2/token')).length };
}
const kinds = (res) => Object.fromEntries(Object.entries(res).map(([k, v]) => [k, v.kind]));

test('두 번 끊겨도 세 번째에 이어지면 정상', () => {
  let bad;
  const t = load({ fail: (u, n) => u === bad && n <= 2 });
  bad = t.url('currencies');
  t.ctx.refreshMeritz_({});
  assert.equal(t.out.res.currencies.kind, 'empty');
  assert.equal(t.tokenCalls(), 0);
});

test('계속 끊기면 그 칸만 오류, 토큰은 다시 받지 않는다', () => {
  let bad;
  const t = load({ fail: (u) => u === bad });
  bad = t.url('currencies');
  t.ctx.refreshMeritz_({});
  assert.equal(t.out.all, undefined);
  const k = kinds(t.out.res);
  assert.equal(k.currencies, 'error');
  assert.equal(t.out.res.currencies.code, 'NET');
  assert.deepEqual(Object.keys(k).filter((n) => k[n] === 'error'), ['currencies']);
  assert.equal(t.calls.filter((u) => u === bad).length, 3);
  assert.equal(t.tokenCalls(), 0);
});

test('토큰 요청도 재시도한다', () => {
  const t = load({ saved: false, fail: (u, n) => u.endsWith('/oauth2/token') && n <= 2 });
  t.ctx.refreshMeritz_({});
  assert.equal(t.tokenCalls(), 3);
  assert.equal(t.out.res.holdings.kind, 'empty');
});

test('토큰 재발급이 끊겨도 다른 칸은 갱신한다', () => {
  const reply = {};
  const t = load({ reply, fail: (u) => u.endsWith('/oauth2/token') });
  reply[t.url('currencies')] = '{"rsp_cd":"IGW50004","rsp_msg":"토큰 오류"}';
  t.ctx.refreshMeritz_({});
  assert.deepEqual(Object.entries(kinds(t.out.res)).filter(([, v]) => v === 'error').map(([n]) => n), ['currencies']);
});

test('접속이 매번 60초씩 걸려도 6분 제한 전에 끝내고 결과를 적는다', () => {
  const t = load({ step: 60000, fail: () => true });
  t.ctx.refreshMeritz_({});
  assert.ok(t.out.res);
  assert.ok(t.calls.length <= 4, `호출 ${t.calls.length}회`);
});
