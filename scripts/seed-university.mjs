// SPDX-License-Identifier: Apache-2.0
// Opt-in, repeatable reference data. Run ensure-docker.ps1 and back up the domain
// database first. No credentials are printed or stored in the result manifest.
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chromium } from "@playwright/test";
import { parseLocalEnv, localUrls } from "./local-config.mjs";

const [directoryArg, outputArg] = process.argv.slice(2);
assert.ok(
  directoryArg && outputArg,
  "Usage: node scripts/seed-university.mjs <university-checkout> <private-output>",
);
const directory = resolve(directoryArg),
  output = resolve(outputArg);
const env = parseLocalEnv(await readFile(join(directory, ".env"), "utf8"));
assert.equal(
  env.COMPOSE_PROJECT_NAME,
  "schoolops-university-check",
  "Reference fixture is restricted to the university validation project",
);
const project = env.COMPOSE_PROJECT_NAME,
  { webOrigin, authOrigin } = localUrls(env);
assert.equal(webOrigin, "http://localhost:18098");
const batch = "an-phu-university-2026-v1";
await mkdir(output, { recursive: true });
function database(code) {
  const input = `import pg from './apps/api/node_modules/pg/lib/index.js'; const pool=new pg.Pool({connectionString:process.env.DATABASE_URL}); try { ${code} } finally { await pool.end(); }`;
  const r = spawnSync(
    "docker",
    ["exec", "-i", project + "-api-1", "node", "--input-type=module"],
    { input, encoding: "utf8", windowsHide: true, timeout: 120000 },
  );
  if (r.status !== 0)
    throw Error("Reference database step failed: " + r.stderr);
  return JSON.parse(r.stdout.trim());
}
const seeded = database(
  `const {seedCampusReference}=await import('./apps/api/dist/campus-reference.js'); console.log(JSON.stringify(await seedCampusReference(pool)));`,
);
console.log("Campus reference: " + JSON.stringify(seeded));
const tokens = {};
async function call(user, path, body, key) {
  if (!tokens[user]) {
    const response = await fetch(
      authOrigin + "/realms/sirocco/protocol/openid-connect/token",
      {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "password",
          client_id: "schoolops-smoke",
          username: user,
          password: env.DEMO_PASSWORD,
        }),
      },
    );
    assert.equal(response.status, 200, "Reference login failed for " + user);
    tokens[user] = (await response.json()).access_token;
  }
  const headers = {
    Authorization: "Bearer " + tokens[user],
    "Content-Type": "application/json",
    ...(key ? { "Idempotency-Key": key } : {}),
  };
  const options = {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  };
  let response = await fetch(webOrigin + "/api" + path, options);
  if (
    response.status === 429 &&
    response.headers.get("X-Sirocco-Gateway") === "APISIX"
  ) {
    const reset = Number(response.headers.get("X-RateLimit-Reset"));
    assert.ok(Number.isFinite(reset) && reset >= 0 && reset <= 60);
    await response.arrayBuffer();
    console.log("Waiting for gateway quota: " + reset + "s");
    await new Promise((r) => setTimeout(r, reset * 1000 + 150));
    response = await fetch(webOrigin + "/api" + path, options);
  }
  const data = await response.json();
  assert.ok(
    response.ok,
    `${user} ${path}: HTTP ${response.status} ${JSON.stringify(data)}`,
  );
  return data;
}
async function ready(id, user = "reporter") {
  for (let n = 0; n < 80; n++) {
    const row = (await call(user, "/g01/cases/" + id)).item;
    if (row.syncStatus === "ready") return row;
    await new Promise((r) => setTimeout(r, 750));
  }
  throw Error("Workflow did not become ready: " + id);
}
async function act(row, user, action, fields = {}) {
  const data = await call(user, "/g01/cases/" + row.id + "/actions", {
    action,
    revision: row.revision,
    ...fields,
  });
  return data.item.syncStatus === "ready" ? data.item : ready(row.id, user);
}
function stableKey(index) {
  const h = createHash("sha256")
    .update(batch + ":" + index)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
// A reference work-order attachment, not a photograph or a signed real record.
const scenarios = [
  [
    "A101",
    "PROJECTOR",
    "Máy chiếu mất tín hiệu HDMI trong tiết học",
    "Đã thử hai máy tính và cáp dự phòng; máy vẫn có nguồn nhưng màn hình báo không nhận tín hiệu. Lớp 80 sinh viên cần phòng thay thế.",
    "high",
    "verification",
  ],
  [
    "A202",
    "AC",
    "Điều hòa giảng đường rò nước tại cửa gió",
    "Nước nhỏ xuống khu vực hàng ghế trước sau khoảng 20 phút vận hành. Giáo vụ đã chuyển người học ra khỏi vùng ướt.",
    "high",
    "verification",
  ],
  [
    "B301",
    "PC",
    "Máy trạm phòng thực hành không khởi động",
    "Máy trạm số 01 dừng tại màn hình kiểm tra ổ đĩa. Không tiếp tục bật tắt để tránh mất dữ liệu bài thực hành.",
    "normal",
    "verification",
  ],
  [
    "C103",
    "AUDIO",
    "Micro giảng đường phát tiếng hú khi tăng âm lượng",
    "Tiếng hú xuất hiện khi dùng micro tại bục giảng; loa còn hoạt động. Đề nghị kiểm tra gain và vị trí loa trước buổi học ngoại ngữ.",
    "normal",
    "verification",
  ],
  [
    "D201",
    "NETWORK",
    "Wi-Fi khu học liệu mất kết nối theo từng đợt",
    "Thiết bị vẫn hiện tên mạng nhưng ngắt kết nối vài phút một lần; mạng dây tại quầy phục vụ vẫn dùng được.",
    "normal",
    "verification",
  ],
  [
    "E102",
    "SAFETY",
    "Đèn chỉ thị thiết bị báo cháy tại phòng thí nghiệm tắt",
    "Quan sát trong vòng kiểm tra đầu ca, đèn nguồn của bộ báo cháy không sáng. Đã báo trực an toàn và tạm dừng sử dụng phòng chờ kiểm tra.",
    "urgent",
    "verification",
  ],
  [
    "F203",
    "BENCH",
    "Bàn thực hành điện không cấp nguồn sau kiểm tra đầu giờ",
    "CB nhánh giữ ở vị trí ngắt; giảng viên đã dán nhãn không sử dụng, chưa tự đóng điện lại để tránh rủi ro.",
    "high",
    "assignment",
  ],
  [
    "G301",
    "LIGHT",
    "Một dãy đèn LED giảng đường nhấp nháy",
    "Dãy đèn phía cửa sổ nhấp nháy khi bật đủ tải, các dãy khác bình thường. Có thể tiếp cận ngoài giờ học sau 17 giờ.",
    "normal",
    "assignment",
  ],
  [
    "H202",
    "PC",
    "Máy tính phòng tiếp nhận không nhận máy in qua mạng",
    "Máy tính vẫn truy cập mạng nội bộ; hàng đợi in treo dù đã khởi động lại ứng dụng. Cần giữ nguyên hồ sơ trên ổ làm việc.",
    "normal",
    "assignment",
  ],
  [
    "A303",
    "PROJECTOR",
    "Hình chiếu lệch màu ảnh hưởng bài giảng",
    "Ảnh chiếu có vùng ám vàng ở góc phải trên cả HDMI và tín hiệu thử nội bộ; đã vệ sinh bề mặt ngoài theo hướng dẫn.",
    "normal",
    "assigned",
  ],
  [
    "B102",
    "NETWORK",
    "Điểm truy cập Wi-Fi không nhận nguồn PoE",
    "Đèn nguồn tắt sau lần kiểm tra sáng. Switch tầng vẫn hoạt động và các điểm truy cập khác chưa ghi nhận lỗi.",
    "high",
    "assigned",
  ],
  [
    "C201",
    "AC",
    "Điều hòa không đạt nhiệt độ cài đặt",
    "Máy chạy liên tục ở 24 độ nhưng phòng vẫn nóng; đã đóng cửa, kiểm tra bộ điều khiển và tránh giảm nhiệt quá thấp.",
    "normal",
    "assigned",
  ],
  [
    "D302",
    "LIGHT",
    "Đèn khu đọc tài liệu không sáng",
    "Ba bộ đèn liên tiếp không sáng; đã bố trí bàn đọc ở vùng đủ ánh sáng, đề nghị kiểm tra nguồn nhánh và driver.",
    "normal",
    "in_progress",
  ],
  [
    "E201",
    "PC",
    "Máy trạm thí nghiệm thường xuyên tự khởi động lại",
    "Lỗi xảy ra trong thao tác phân tích dữ liệu, không xảy ra khi đứng chờ. Đã sao lưu dữ liệu đầu ca và ghi nhận mã lỗi để chẩn đoán.",
    "high",
    "in_progress",
  ],
  [
    "F101",
    "BENCH",
    "Bộ nguồn bàn thực hành có tiếng rung bất thường",
    "Tiếng rung tăng khi tải trên 50 phần trăm. Đã cách ly thiết bị và chuyển nhóm học sang bàn dự phòng.",
    "high",
    "waiting",
  ],
  [
    "G202",
    "AC",
    "Dàn lạnh giảng đường cần thay bo điều khiển",
    "Thiết bị báo lỗi liên tục và không nhận điều khiển; tổ kỹ thuật đã kiểm tra nguồn đầu vào, cần báo giá vật tư để xử lý.",
    "high",
    "budget_review",
  ],
  [
    "A402",
    "AUDIO",
    "Khôi phục âm thanh bục giảng sau thay cáp tín hiệu",
    "Âm thanh chỉ phát một bên loa. Tổ kỹ thuật cần kiểm tra đầu nối và thử tải trước khi bàn giao cho giáo vụ.",
    "normal",
    "closed",
  ],
  [
    "B203",
    "PROJECTOR",
    "Khắc phục máy chiếu tự tắt khi đang giảng",
    "Máy chiếu tự tắt sau khoảng 15 phút, quạt có tiếng lớn. Đề nghị vệ sinh bộ lọc và kiểm tra khả năng tản nhiệt.",
    "normal",
    "closed",
  ],
  [
    "C302",
    "LIGHT",
    "Thay driver đèn giảng đường bị mất sáng",
    "Một cụm đèn phía bảng không sáng làm khó quan sát nội dung. Đã kiểm tra công tắc và ghi nhận vị trí cụm lỗi.",
    "normal",
    "closed",
  ],
  [
    "D102",
    "NETWORK",
    "Khôi phục điểm truy cập khu học liệu tầng trệt",
    "Sinh viên không kết nối được điểm truy cập tại khu bàn nhóm; các khu khác dùng bình thường. Cần kiểm tra cấu hình cổng và dây mạng.",
    "normal",
    "closed",
  ],
];
async function worksheetImage(code) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 760 },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      '<!doctype html><meta charset="utf-8"><style>body{font:20px/1.65 system-ui;background:#edf3fa;color:#182433;padding:48px}article{background:white;border:2px solid #206bc4;border-radius:20px;padding:36px}h1{font-size:30px;color:#18549a}strong{display:block;color:#8a4900;background:#fff0d6;padding:12px}li{padding:8px 0}footer{border-top:1px solid #ddd;padding-top:16px;font-size:16px}</style><article><strong>ĐẠI HỌC GIẢ ĐỊNH · TÀI LIỆU THAM CHIẾU</strong><h1>Phiếu kiểm tra thiết bị ' +
        code +
        "</h1><p>Đại học An Phú · Phòng Quản trị cơ sở vật chất</p><ul><li>Kiểm tra nguồn cấp và kết nối.</li><li>Chạy thử chức năng theo tình huống tham chiếu.</li><li>Kiểm tra vị trí lắp đặt, vệ sinh và bàn giao.</li></ul><footer>Ảnh phiếu được tạo để đánh giá quy trình phần mềm.<br>Không phải ảnh hiện trường hay biên bản có chữ ký của trường thật.</footer></article>",
    );
    return await page.screenshot({ type: "png" });
  } finally {
    await browser.close();
  }
}
const existing = database(
  `console.log(JSON.stringify((await pool.query("SELECT id,idempotency_key AS key FROM cases WHERE reference_batch_id=$1",[${JSON.stringify(batch)}])).rows));`,
);
const known = new Set(existing.map((x) => x.key)),
  manifest = [...existing];
for (let i = 0; i < scenarios.length; i++) {
  const [room, category, title, description, priority, target] = scenarios[i],
    key = stableKey(i);
  if (known.has(key)) {
    console.log("Preserved existing reference scenario " + (i + 1));
    continue;
  }
  let row = (
    await call(
      "reporter",
      "/g01/cases",
      {
        title,
        roomId: room,
        assetId: room + "-" + category,
        description,
        priority,
      },
      key,
    )
  ).item;
  row = await ready(row.id);
  // Attach provenance immediately: re-running never advances a user's altered case.
  database(
    `await pool.query("UPDATE cases SET reference_batch_id=$2 WHERE id=$1 AND reference_batch_id IS NULL",[${JSON.stringify(row.id)},${JSON.stringify(batch)}]); console.log("{}");`,
  );
  manifest.push({ id: row.id, key, target });
  if (target !== "verification") {
    row = await act(row, "coordinator", "claim_intake");
    row = await act(row, "coordinator", "accept");
    if (target !== "assignment") {
      row = await act(row, "coordinator", "assign", {
        technicianId: "33333333-3333-4333-8333-333333333333",
        approverId: "44444444-4444-4444-8444-444444444444",
        dueAt: new Date(
          Date.now() + (priority === "high" ? 1 : 3) * 86400000,
        ).toISOString(),
        repairMode: target === "budget_review" ? "funded" : "internal",
      });
      if (target !== "assigned") {
        row = await act(row, "technician", "receive");
        row = await act(row, "technician", "save_diagnosis", {
          diagnosis:
            target === "waiting"
              ? "Bộ nguồn có dấu hiệu rung lõi và tăng nhiệt khi có tải. Giữ thiết bị cách ly, chờ bộ nguồn thay thế đúng thông số."
              : target === "budget_review"
                ? "Nguồn vào ổn định; bo điều khiển không cấp tín hiệu cho quạt dàn lạnh. Cần thay bo tương thích và chạy thử có tải."
                : "Đã kiểm tra nguồn vào và đầu nối, khoanh vùng cụm thiết bị lỗi. Duy trì cách ly trong thời gian sửa và bố trí thiết bị dự phòng.",
        });
        if (target === "waiting")
          row = await act(row, "technician", "wait_work", {
            blocker: "materials",
            reason:
              "Kho không còn bộ nguồn đúng công suất; đang đề nghị cấp vật tư từ nhà cung cấp, giữ nguyên cách ly thiết bị.",
            reviewAt: new Date(Date.now() + 2 * 86400000).toISOString(),
          });
        if (target === "budget_review")
          row = await act(row, "technician", "request_budget", {
            amount: 2850000,
            reason:
              "Thay bo điều khiển tương thích, gồm vật tư và công kiểm tra; đề nghị phê duyệt trước khi đặt mua.",
          });
        if (target === "closed") {
          const pdf = await worksheetImage(row.code),
            upload = await fetch(
              webOrigin + "/api/g01/cases/" + row.id + "/evidence",
              {
                method: "POST",
                headers: {
                  Authorization: "Bearer " + tokens.technician,
                  "Content-Type": "application/octet-stream",
                  "X-File-Name": encodeURIComponent(
                    "phieu-tham-chieu-" + row.code + ".png",
                  ),
                  "X-Task-Id": row.taskId,
                  "Idempotency-Key": stableKey(100 + i),
                },
                body: pdf,
              },
            );
          assert.equal(upload.status, 201, "Reference worksheet upload");
          const file = (await upload.json()).item;
          let clean = false;
          for (let n = 0; n < 90; n++) {
            const e = (
              await call("technician", "/g01/cases/" + row.id + "/evidence")
            ).items.find((e) => e.id === file.id);
            if (e?.scanStatus === "clean") {
              clean = true;
              break;
            }
            assert.notEqual(e?.scanStatus, "rejected");
            await new Promise((r) => setTimeout(r, 1000));
          }
          assert.ok(clean, "Reference attachment scan timeout");
          row = await act(row, "technician", "submit", {
            measures:
              "Kiểm tra nguồn nhánh, vệ sinh điểm tiếp xúc, thay cụm vật tư phù hợp và cố định đầu nối. Chạy thử theo phiếu kiểm tra tham chiếu đính kèm.",
            result:
              "Kết quả tình huống tham chiếu: thiết bị vận hành ổn định qua ba lần thử, không tái hiện lỗi được báo. Đã vệ sinh và bàn giao vị trí làm việc.",
          });
          row = await act(row, "approver", "approve", {
            acceptance: {
              functionPassed: true,
              handoverConfirmed: true,
              functionTest:
                "Tình huống tham chiếu: thử chức năng ở điều kiện sử dụng, kiểm tra kết nối và vận hành liên tục 30 phút.",
              handoverTo: "Bộ phận giáo vụ và phụ trách phòng",
              note: "Biên bản tạo cho trường giả định, không thay biên bản nghiệm thu của trường thật.",
            },
          });
        }
      }
    }
  }
  console.log(
    "Reference scenario " +
      (i + 1) +
      "/" +
      scenarios.length +
      ": " +
      row.code +
      " " +
      row.status,
  );
  await writeFile(
    join(output, "reference-cases.json"),
    JSON.stringify({ batch, fictional: true, items: manifest }, null, 2),
  );
}
const { finishReference } = await import("./classify-reference.mjs");
await finishReference(database, output, batch, seeded, manifest);
