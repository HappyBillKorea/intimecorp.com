const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "inq-store-"));
const { saveInquiry, listInquiries, deleteInquiry } = require("../lib/store");
const { createServer } = require("../server");

const data = { topic: "partner", name: "테스트", org: "", contact: "test@example.com", message: "문의가 사라지면 안 됩니다." };

async function withServer(opts, fn) {
  const server = createServer(opts);
  await new Promise((r) => server.listen(0, r));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}
const post = (base, body) => fetch(`${base}/api/contact`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("문의를 저장하고 최신순으로 읽고 지울 수 있다", () => {
  const a = saveInquiry(data);
  const b = saveInquiry({ ...data, name: "두번째" });
  const list = listInquiries();
  assert.equal(list[0].id, b.id);
  assert.ok(list.find((x) => x.id === a.id));
  assert.equal(deleteInquiry(a.id), true);
  assert.equal(listInquiries().find((x) => x.id === a.id), undefined);
  deleteInquiry(b.id);
});

test("1년이 지난 문의는 자동으로 지워진다", () => {
  const a = saveInquiry(data);
  const later = Date.parse(a.at) + 366 * 24 * 60 * 60 * 1000;
  assert.equal(listInquiries(later).find((x) => x.id === a.id), undefined);
  assert.equal(listInquiries().find((x) => x.id === a.id), undefined);
});

test("메일이 실패해도 저장됐으면 방문자에게 접수 성공으로 보인다", async () => {
  const saved = [];
  await withServer({ notify: async () => false, save: (d) => saved.push(d) }, async (base) => {
    const r = await post(base, { ...data, agree: true });
    assert.equal(r.status, 200);
  });
  assert.equal(saved.length, 1);
});

test("저장도 메일도 안 되면 실패로 알린다", async () => {
  await withServer({ notify: async () => false, save: () => { throw new Error("disk"); } }, async (base) => {
    const r = await post(base, { ...data, agree: true });
    assert.equal(r.status, 502);
  });
});

test("문의 보관함(/admin)은 비밀번호가 없으면 열리지 않고, 맞으면 문의가 보이며 지울 수 있다", async () => {
  delete process.env.ADMIN_PASSWORD;
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/admin`)).status, 404);
  });
  process.env.ADMIN_PASSWORD = "pw-test-123";
  const item = saveInquiry({ ...data, message: "<script>alert(1)</script> 보관함 확인" });
  try {
    await withServer({}, async (base) => {
      const no = await fetch(`${base}/admin`);
      assert.equal(no.status, 401);
      assert.match(no.headers.get("www-authenticate"), /Basic/);
      const wrong = await fetch(`${base}/admin`, { headers: { Authorization: "Basic " + Buffer.from("admin:nope").toString("base64") } });
      assert.equal(wrong.status, 401);
      const auth = { Authorization: "Basic " + Buffer.from("admin:pw-test-123").toString("base64") };
      const ok = await fetch(`${base}/admin`, { headers: auth });
      assert.equal(ok.status, 200);
      const html = await ok.text();
      assert.match(html, /보관함 확인/);
      assert.doesNotMatch(html, /<script>alert/);
      assert.match(html, /제휴·협업 제안/);

      const evil = await fetch(`${base}/admin/delete`, { method: "POST", redirect: "manual", headers: { ...auth, Origin: "https://evil.example", "Content-Type": "application/x-www-form-urlencoded" }, body: `id=${item.id}` });
      assert.equal(evil.status, 403);
      const del = await fetch(`${base}/admin/delete`, { method: "POST", redirect: "manual", headers: { ...auth, "Content-Type": "application/x-www-form-urlencoded" }, body: `id=${item.id}` });
      assert.equal(del.status, 303);
      assert.equal(listInquiries().find((x) => x.id === item.id), undefined);
    });
  } finally {
    delete process.env.ADMIN_PASSWORD;
  }
});

test("개인정보 처리방침: 서버 보관함 저장과 1년 뒤 자동 삭제를 알린다", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "privacy.html"), "utf8");
  assert.match(html, /보관함에 저장/);
  assert.match(html, /1년이 지나면 자동으로 지웁니다/);
});
