import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { superadminGuard } from "./superadminGuard.js";
import { signSuperadminToken, verifySuperadminToken } from "./superadminAuth.js";
import { env } from "../../config/env.js";

function createRes() {
  return {
    status(code: number) {
      this.code = code;
      return this;
    },
    json(body: any) {
      this.body = body;
      return this;
    },
  } as any;
}

test("superadminGuard rejects missing bearer token", () => {
  const req: any = { headers: {} };
  const res = createRes();
  superadminGuard(req, res, () => {
    throw new Error("next should not be called");
  });
  assert.equal(res.code, 401);
});

test("superadminGuard rejects a token signed with the wrong secret", () => {
  const badToken = jwt.sign({ role: "superadmin" }, "wrong-secret", { expiresIn: "12h" });
  const req: any = { headers: { authorization: `Bearer ${badToken}` } };
  const res = createRes();
  superadminGuard(req, res, () => {
    throw new Error("next should not be called");
  });
  assert.equal(res.code, 401);
});

test("superadminGuard rejects a valid-secret token with the wrong role claim", () => {
  const wrongRoleToken = jwt.sign({ role: "admin" }, env.SUPERADMIN_JWT_SECRET, { expiresIn: "12h" });
  const req: any = { headers: { authorization: `Bearer ${wrongRoleToken}` } };
  const res = createRes();
  superadminGuard(req, res, () => {
    throw new Error("next should not be called");
  });
  assert.equal(res.code, 401);
});

test("superadminGuard calls next and attaches req.superadmin for a valid token", () => {
  const token = signSuperadminToken();
  const req: any = { headers: { authorization: `Bearer ${token}` } };
  const res = createRes();
  let nextCalled = false;
  superadminGuard(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal(req.superadmin, true);
});

test("verifySuperadminToken round-trips a token produced by signSuperadminToken", () => {
  const token = signSuperadminToken();
  const claims = verifySuperadminToken(token);
  assert.equal(claims.role, "superadmin");
});
