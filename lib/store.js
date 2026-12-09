// 문의를 서버(Railway 저장 공간 /data)에 먼저 저장해, 메일 전달이 실패해도 문의가 사라지지 않게 합니다.
// 1년이 지난 문의는 읽을 때 자동으로 지웁니다(개인정보 처리방침).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const KEEP_MS = 365 * 24 * 60 * 60 * 1000;

function dataDir() {
  if (process.env.DATA_DIR) return process.env.DATA_DIR;
  return fs.existsSync("/data") ? "/data" : path.join(__dirname, "..", "data");
}
const fileOf = () => path.join(dataDir(), "inquiries.jsonl");

function readAll() {
  let raw = "";
  try {
    raw = fs.readFileSync(fileOf(), "utf8");
  } catch {
    return [];
  }
  return raw.split("\n").filter(Boolean).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
}

function writeAll(list) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = fileOf() + ".tmp";
  fs.writeFileSync(tmp, list.map((x) => JSON.stringify(x)).join("\n") + (list.length ? "\n" : ""));
  fs.renameSync(tmp, fileOf());
}

function saveInquiry(data) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const item = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    topic: data.topic, name: data.name, org: data.org, contact: data.contact, message: data.message,
  };
  fs.appendFileSync(fileOf(), JSON.stringify(item) + "\n");
  return item;
}

// 최신순. 1년 지난 것은 지웁니다.
function listInquiries(now = Date.now()) {
  const all = readAll();
  const keep = all.filter((x) => now - Date.parse(x.at) < KEEP_MS);
  if (keep.length !== all.length) writeAll(keep);
  return keep.reverse();
}

function deleteInquiry(id) {
  const all = readAll();
  const keep = all.filter((x) => x.id !== id);
  if (keep.length === all.length) return false;
  writeAll(keep);
  return true;
}

module.exports = { saveInquiry, listInquiries, deleteInquiry, dataDir };
