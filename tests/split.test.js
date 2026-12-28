const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { FakeSheet, FakeSpreadsheet } = require('./fake_sheets');

function setup() {
  const ctx = vm.createContext({
    LockService: { getDocumentLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { flush() {} }
  });
  for (const f of ['logic', 'triggers']) vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/' + f + '.gs', 'utf8'), ctx);
  const plan = new FakeSheet([]), book = new FakeSheet([['날짜']]), settings = new FakeSheet([]);
  const ss = new FakeSpreadsheet({월급분담표:plan, 내역:book, 설정:settings});
  settings.set(2,5,'신랑'); settings.set(3,5,'신부');
  for (let n=0;n<51;n++) plan.set(n+29,1,ctx.shiftYm(202610,n));
  plan.set(28,2,'관리비'); plan.set(28,3,'가스비');
  const edit = () => ctx.onEdit({source:ss,range:{getSheet:()=>plan,getRow:()=>31,getColumn:()=>2,getNumRows:()=>1,getNumColumns:()=>2}});
  return {plan,book,edit};
}

test('월별 총액 수정, 0원, 삭제, 재실행과 실제 거래 보존', () => {
  const {plan,book,edit}=setup();
  const raw=[new Date(2026,11,5),'신랑','지출','관리비','','','','200000','KRW','관리비',200000,202612];
  book.rows.push(raw,[...raw.slice(0,9),'가스비',14060,202612],[...raw.slice(0,11),202611]);
  plan.set(31,2,220000); plan.set(31,3,0);
  edit(); edit();
  assert.equal(book.rows.length,6);
  assert.equal(book.get(5,8),20000); assert.equal(book.get(6,8),-14060);
  plan.set(31,2,225000); plan.set(31,3,''); edit();
  assert.equal(book.get(5,8),25000); assert.equal(book.get(6,1),'');
  plan.set(31,2,''); edit();
  assert.equal(book.get(5,1),''); assert.equal(book.get(2,11),200000);
});

test('19개 항목 일괄 입력, 월급 반복 등록 및 잘못된 금액 거부', () => {
  const {plan,book,edit}=setup();
  for(let c=2;c<=20;c++) plan.set(31,c,1000);
  edit();
  assert.equal(book.rows.length,20);
  assert.equal(book.get(14,2),'신부'); assert.equal(book.get(14,3),'수입');
  assert.equal(book.get(20,3),'저축');
  book.rows.push([new Date(2026,11,5),'신부','수입','월급2','','','',1000,'KRW','월급여',1000,202612]);
  edit(); assert.equal(book.get(14,1),''); assert.equal(book.get(21,8),1000);
  plan.set(31,2,-5); assert.throws(edit,/금액/);
});

test('조정행 결제수단 보존', () => {
  const {plan,book,edit}=setup();
  plan.set(31,2,150000); edit();
  book.set(2,6,'통장'); plan.set(31,2,155000); edit();
  assert.equal(book.get(2,6),'통장'); assert.equal(book.get(2,8),155000);
});

test('부부별 고정비와 유류비를 구분하고 같은 사람의 거래만 차감', () => {
  const {plan,book,edit}=setup();
  for (const [col,amount] of [[5,150000],[6,60000],[21,250000],[22,250000],[23,120000],[24,100000],[25,60000],[26,35000]]) plan.set(31,col,amount);
  for (const [who,cat,memo,n] of [['신랑','보험비','보험',120000],['신부','보험비','보험',200000],['신부','교통비','주유',70000],['신부','교통비','지하철',50000],['신랑','교통비','버스',40000]])
    book.rows.push([new Date(2026,11,1),who,'지출',cat,'','','',n,'KRW',memo,n,202612]);
  edit(); edit();
  assert.deepEqual(book.rows.slice(6).map(r => r[7]),[30000,20000,250000,50000,50000,100000,10000,35000]);
  assert.equal(book.get(9,3),'저축');
  assert.ok(book.rows.slice(8).every(r=>r[1]==='신부'));
  assert.ok(book.rows.slice(9).every(r=>r[2]==='지출'));
});
