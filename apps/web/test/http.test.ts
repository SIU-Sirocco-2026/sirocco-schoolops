// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ApiError,
  authenticatedRequest,
  decodeResponse,
  isAdminPortalAccessDenial,
  isCoreAccountAccessDenial,
  isVerifiedAccessDenial,
} from "../src/http.js";

test("refresh failure gives sign-in guidance and never dispatches a mutation", async () => {
  let calls = 0;
  const request = authenticatedRequest(
    () => ({
      token: "expired-test-token",
      updateToken: async () => {
        throw undefined;
      },
    }),
    async () => {
      calls++;
      return Response.json({});
    },
  );
  await assert.rejects(
    request("/api/g01/cases", { method: "POST", body: "{}" }),
    (error: ApiError) =>
      error instanceof ApiError &&
      error.status === 401 &&
      !isVerifiedAccessDenial(error) &&
      /đăng nhập lại/.test(error.message),
  );
  assert.equal(calls, 0);
});

test("a resolved refresh without a token cannot send Bearer undefined", async () => {
  let calls = 0;
  const request = authenticatedRequest(
    () => ({ updateToken: async () => false }),
    async () => {
      calls++;
      return Response.json({});
    },
  );
  await assert.rejects(
    request("/api/g01/cases"),
    (error: ApiError) => error instanceof ApiError && error.status === 401 && error.origin === "session",
  );
  assert.equal(calls, 0);
});

test("only access denials received from HTTP are classified as verified permission loss", async () => {
  for (const status of [401, 403, 404]) await assert.rejects(
    decodeResponse(Response.json({ error: { message: "Synthetic denial" } }, { status })),
    error => isVerifiedAccessDenial(error),
  );
  for (const error of [new Error("Network failed"), new ApiError("server", 503), new ApiError("refresh failed", 401, 0, "session")])
    assert.equal(isVerifiedAccessDenial(error), false);
});

test("Core account permission denials stay local to account management instead of closing the admin portal", async () => {
  for (const code of ["IDENTITY_ADMIN_REQUIRED", "CORE_MEMBERSHIP_REQUIRED"]) {
    await assert.rejects(
      decodeResponse(Response.json({ error: { code, message: "Thiếu quyền Core" } }, { status: 403 })),
      error =>
        isVerifiedAccessDenial(error) &&
        isCoreAccountAccessDenial(error) &&
        !isAdminPortalAccessDenial(error),
    );
  }
  for (const code of ["ACCOUNT_NOT_MANAGED", "ACCOUNT_REQUEST_NOT_FOUND"]) {
    await assert.rejects(
      decodeResponse(Response.json({ error: { code, message: "Không tìm thấy" } }, { status: 404 })),
      error =>
        isVerifiedAccessDenial(error) &&
        !isCoreAccountAccessDenial(error) &&
        !isAdminPortalAccessDenial(error),
    );
  }
  for (const [status, code] of [
    [403, "ACCOUNT_ADMIN_REQUIRED"],
    [403, "MEMBERSHIP_DISABLED"],
    [401, "INVALID_TOKEN"],
    [403, undefined],
  ] as const) {
    await assert.rejects(
      decodeResponse(Response.json({ error: { ...(code ? { code } : {}), message: "Mất quyền SchoolOps" } }, { status })),
      error => isAdminPortalAccessDenial(error) && !isCoreAccountAccessDenial(error),
    );
  }
  for (const code of ["CONNECTOR_SCOPE_DENIED", "INVALID_CONNECTOR", "IDENTITY_NOT_CONFIGURED", "ACCOUNT_CORE_AUTH_MISMATCH"]) {
    await assert.rejects(
      decodeResponse(Response.json({ error: { code, message: "Lỗi cấu hình Core" } }, { status: 503 })),
      error => isCoreAccountAccessDenial(error) && !isAdminPortalAccessDenial(error),
    );
  }
  await assert.rejects(
    decodeResponse(Response.json({ error: { code: "ACCOUNT_CORE_UNAVAILABLE", message: "Mất kết nối Core" } }, { status: 503 })),
    error => !isCoreAccountAccessDenial(error) && !isAdminPortalAccessDenial(error),
  );
  assert.equal(isCoreAccountAccessDenial(new Error("Network failed")), false);
  assert.equal(isAdminPortalAccessDenial(new Error("Network failed")), false);
});

test("one valid request preserves body, idempotency key and file content type without automatic replay", async () => {
  let refreshes = 0;
  let calls = 0;
  const data = new Uint8Array([1, 2, 3]);
  const request = authenticatedRequest(
    () => ({
      token: "unit-test-token",
      updateToken: async () => {
        refreshes++;
        return false;
      },
    }),
    async (_url, init) => {
      calls++;
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("Authorization"), "Bearer unit-test-token");
      assert.equal(headers.get("Content-Type"), "application/octet-stream");
      assert.equal(headers.get("Idempotency-Key"), "unit-test-key");
      assert.equal(init?.body, data);
      return new Response("gateway error", { status: 502 });
    },
  );
  await assert.rejects(
    request("/api/g01/cases/id/evidence", {
      method: "POST",
      body: data,
      headers: {
        "Content-Type": "application/octet-stream",
        "Idempotency-Key": "unit-test-key",
      },
    }),
    (error: ApiError) =>
      error.status === 502 && /kiểm tra kết quả/.test(error.message),
  );
  assert.equal(refreshes, 1);
  assert.equal(calls, 1);
});
test("HTML quota response provides wait/retry guidance without exposing markup", async () => {
  await assert.rejects(
    decodeResponse(
      new Response("<html>private gateway internals</html>", {
        status: 429,
        headers: { "X-RateLimit-Reset": "12.5" },
      }),
    ),
    (e: ApiError) =>
      e.status === 429 &&
      e.retryAfterMs === 12600 &&
      /chờ 13 giây/.test(e.message) &&
      !e.message.includes("html"),
  );
});
test("missing or malformed quota reset is bounded", async () => {
  for (const value of ["bad", "-1", "999999"])
    await assert.rejects(
      decodeResponse(
        new Response("", {
          status: 429,
          headers: { "X-RateLimit-Reset": value },
        }),
      ),
      (e: ApiError) => e.retryAfterMs === 60100,
    );
});
test("an explicit retry delay takes precedence over the outer gateway window", async () => {
  await assert.rejects(
    decodeResponse(new Response("", {
      status: 429,
      headers: { "Retry-After": "60", "X-RateLimit-Reset": "5" },
    })),
    (e: ApiError) => e.status === 429 && e.retryAfterMs === 60100,
  );
});
test("HTML server failures advise checking result before repeating mutation", async () => {
  await assert.rejects(
    decodeResponse(new Response("<html>error</html>", { status: 502 })),
    (e: ApiError) => e.status === 502 && /kiểm tra kết quả/.test(e.message),
  );
});
test("business errors preserve API message and successful downloads stay binary", async () => {
  await assert.rejects(
    decodeResponse(
      Response.json(
        { error: { message: "Cần bằng chứng sạch." } },
        { status: 409 },
      ),
    ),
    /Cần bằng chứng sạch/,
  );
  assert.deepEqual(await decodeResponse(Response.json({ item: 1 })), {
    item: 1,
  });
  const blob = await decodeResponse<Blob>(
    new Response("file contents", {
      headers: { "Content-Type": "text/plain" },
    }),
  );
  assert.equal(await blob.text(), "file contents");
});

test("incomplete successful JSON explains that a mutation result must be checked before retrying", async () => {
  await assert.rejects(
    decodeResponse(new Response('{"item":', {
      status: 201,
      headers: { "Content-Type": "application/json" },
    })),
    (error: Error) => error instanceof ApiError && error.status === 201 && /làm mới/.test(error.message) && /trước khi gửi lại/.test(error.message),
  );
});
