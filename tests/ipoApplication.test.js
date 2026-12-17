const assert = require("assert");
const crypto = require("crypto");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const config = require("../src/config/env");
const User = require("../src/models/user");
const InvestorProfile = require("../src/models/investorProfileModel");
const IpoApplication = require("../src/models/ipoApplicationModel");
const upstoxIpoService = require("../src/services/upstoxIpoService");
const ipoApplicationRouter = require("../src/routes/ipoApplicationRoutes");
const errorHandler = require("../src/middleware/errorMiddleware");

const FICTIONAL_IPO = {
  id: "acme-fintech-limited-ipo",
  name: "Acme Fintech Limited IPO",
  symbol: "ACMEFIN",
  issue_type: "regular",
  lot_size: 15,
  minimum_price: 100,
  maximum_price: 120,
  status: "open",
};

function createInMemoryApplicationStore(profileStore) {
  const docs = [];

  function matchQuery(doc, query) {
    return Object.entries(query).every(([key, expected]) => {
      if (expected && typeof expected === "object" && "$ne" in expected) {
        return String(doc[key]) !== String(expected.$ne);
      }
      return String(doc[key]) === String(expected);
    });
  }

  function populateDoc(doc, field) {
    if (!doc) return null;
    const copy = { ...doc };
    if (field === "investorProfile") {
      const profile = profileStore.find(
        (p) => String(p._id) === String(doc.investorProfile)
      );
      copy.investorProfile = profile
        ? {
            _id: profile._id,
            displayName: profile.displayName,
            relationship: profile.relationship,
            maskedPan: profile.maskedPan,
          }
        : null;
    }
    return copy;
  }

  function wrapSingle(doc) {
    if (!doc) {
      return {
        select: () => ({ lean: () => Promise.resolve(null) }),
        populate: () => ({ lean: () => Promise.resolve(null) }),
        then: (resolve, reject) => Promise.resolve(null).then(resolve, reject),
      };
    }
    doc.save = async () => {
      doc.updatedAt = new Date();
      return doc;
    };
    return {
      select: () => ({ lean: () => Promise.resolve({ ...doc }) }),
      populate: (field) => ({
        lean: () => Promise.resolve(populateDoc(doc, field)),
      }),
      then: (resolve, reject) => Promise.resolve(doc).then(resolve, reject),
    };
  }

  function wrapChain(result) {
    let populatedField = null;
    const chain = {
      populate(field) {
        populatedField = field;
        return chain;
      },
      sort() {
        result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        return chain;
      },
      select() {
        return chain;
      },
      lean() {
        return Promise.resolve(
          result.map((d) =>
            populatedField ? populateDoc(d, populatedField) : { ...d }
          )
        );
      },
      then(resolve, reject) {
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return chain;
  }

  return {
    docs,
    findOne(query) {
      const found = docs.find((d) => matchQuery(d, query)) || null;
      return wrapSingle(found);
    },
    find(query) {
      const matched = docs.filter((d) => matchQuery(d, query));
      return wrapChain(matched);
    },
    async create(payload) {
      const duplicate = docs.find(
        (d) =>
          String(d.user) === String(payload.user) &&
          String(d.investorProfile) === String(payload.investorProfile) &&
          d.ipoId === payload.ipoId
      );
      if (duplicate) {
        const err = new Error("Duplicate key");
        err.code = 11000;
        throw err;
      }
      const now = new Date();
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        ...payload,
        createdAt: now,
        updatedAt: now,
      };
      docs.push(doc);
      return doc;
    },
    async findOneAndDelete(query) {
      const idx = docs.findIndex((d) => matchQuery(d, query));
      if (idx === -1) return null;
      const [removed] = docs.splice(idx, 1);
      return removed;
    },
  };
}

async function runTests() {
  const originalConfig = { jwtSecret: config.jwtSecret };
  config.jwtSecret = crypto.randomBytes(32).toString("hex");

  const userAId = new mongoose.Types.ObjectId();
  const userBId = new mongoose.Types.ObjectId();
  const profileAId = new mongoose.Types.ObjectId();
  const profileBId = new mongoose.Types.ObjectId();
  const nonExistentProfileId = new mongoose.Types.ObjectId();

  // Fictional test-only profiles (never real PANs)
  const profileStore = [
    {
      _id: profileAId,
      user: userAId,
      displayName: "Test Investor A",
      relationship: "self",
      maskedPan: "XXXXXX234F",
      panCiphertext: "secret-cipher-a",
      panIv: "secret-iv-a",
      panAuthTag: "secret-tag-a",
      panHmac: "secret-hmac-a",
    },
    {
      _id: profileBId,
      user: userBId,
      displayName: "Test Investor B",
      relationship: "spouse",
      maskedPan: "XXXXXX678K",
      panCiphertext: "secret-cipher-b",
      panIv: "secret-iv-b",
      panAuthTag: "secret-tag-b",
      panHmac: "secret-hmac-b",
    },
  ];

  const appStore = createInMemoryApplicationStore(profileStore);

  // Save originals to restore cleanly after tests
  const origUserFindById = User.findById;
  const origProfileFindOne = InvestorProfile.findOne;
  const origAppFindOne = IpoApplication.findOne;
  const origAppFind = IpoApplication.find;
  const origAppCreate = IpoApplication.create;
  const origAppFindOneAndDelete = IpoApplication.findOneAndDelete;
  const origFetchUpstoxIPODetails = upstoxIpoService.fetchUpstoxIPODetails;

  let upstoxMode = "ok";

  User.findById = async (id) => {
    if (String(id) === String(userAId)) return { _id: userAId, email: "a@test.local" };
    if (String(id) === String(userBId)) return { _id: userBId, email: "b@test.local" };
    return null;
  };

  InvestorProfile.findOne = (query) => {
    const found =
      profileStore.find(
        (p) =>
          String(p._id) === String(query._id) &&
          String(p.user) === String(query.user)
      ) || null;
    return {
      lean: () => Promise.resolve(found ? { ...found } : null),
      then: (resolve, reject) => Promise.resolve(found).then(resolve, reject),
    };
  };

  IpoApplication.findOne = (q) => appStore.findOne(q);
  IpoApplication.find = (q) => appStore.find(q);
  IpoApplication.create = (p) => appStore.create(p);
  IpoApplication.findOneAndDelete = (q) => appStore.findOneAndDelete(q);

  upstoxIpoService.fetchUpstoxIPODetails = async (ipoId) => {
    if (upstoxMode === "unavailable") {
      const err = new Error("Upstream unavailable");
      err.statusCode = 503;
      throw err;
    }
    if (ipoId !== FICTIONAL_IPO.id) {
      const err = new Error("IPO not found");
      err.statusCode = 404;
      throw err;
    }
    return {
      item: { ...FICTIONAL_IPO },
      cached: false,
      stale: false,
      fetchedAt: Date.now(),
    };
  };

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/ipo-applications", ipoApplicationRouter);
  app.use(errorHandler);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/ipo-applications`;

  const tokenA = jwt.sign({ userId: String(userAId) }, config.jwtSecret);
  const tokenB = jwt.sign({ userId: String(userBId) }, config.jwtSecret);

  async function request(method, path = "", { token, body } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers["Cookie"] = `token=${token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  let passed = 0;
  let failed = 0;
  async function test(name, fn) {
    try {
      await fn();
      passed += 1;
      console.log(`PASS: ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`FAIL: ${name} -> ${err.message}`);
    }
  }

  let createdAppId = null;

  try {
    await test("1. Unauthenticated requests return 401", async () => {
      const r1 = await request("GET");
      const r2 = await request("POST", "", { body: {} });
      assert.strictEqual(r1.status, 401);
      assert.strictEqual(r2.status, 401);
    });

    await test("2. Create valid application computes sharesApplied & amountBlocked server-side", async () => {
      const res = await request("POST", "", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileId: String(profileAId),
          category: "retail",
          lotsApplied: 2,
          bidPrice: 115,
          applicationNumber: "APP-1001",
        },
      });
      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.data.success, true);
      const a = res.data.application;
      createdAppId = a._id;
      assert.strictEqual(a.officialLotSize, 15);
      assert.strictEqual(a.sharesApplied, 30);
      assert.strictEqual(a.amountBlocked, 3450);
      assert.strictEqual(a.statusSource, "manual_user");
      assert.strictEqual(a.ipoName, FICTIONAL_IPO.name);
      assert.strictEqual(a.ipoSymbol, FICTIONAL_IPO.symbol);
    });

    await test("3. Client-supplied financial/status fields are rejected (400)", async () => {
      const res = await request("POST", "", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileId: String(profileAId),
          category: "retail",
          lotsApplied: 1,
          bidPrice: 110,
          sharesApplied: 999,
          amountBlocked: 1,
          statusSource: "official_api",
        },
      });
      assert.strictEqual(res.status, 400);
    });

    await test("4. Invalid investor profile ownership or missing profile is rejected (404)", async () => {
      const crossUser = await request("POST", "", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileId: String(profileBId),
          category: "retail",
          lotsApplied: 1,
          bidPrice: 110,
        },
      });
      assert.strictEqual(crossUser.status, 404);

      const missing = await request("POST", "", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileId: String(nonExistentProfileId),
          category: "retail",
          lotsApplied: 1,
          bidPrice: 110,
        },
      });
      assert.strictEqual(missing.status, 404);
    });

    await test("5. Out-of-band bidPrice on create is rejected (422)", async () => {
      const res = await request("POST", "", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileId: String(profileAId),
          category: "retail",
          lotsApplied: 1,
          bidPrice: 150,
        },
      });
      assert.strictEqual(res.status, 422);
    });

    await test("6. Duplicate application for same user, profile & IPO is rejected (409)", async () => {
      const res = await request("POST", "", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileId: String(profileAId),
          category: "retail",
          lotsApplied: 1,
          bidPrice: 110,
        },
      });
      assert.strictEqual(res.status, 409);
    });

    await test("7. Invalid IPO ID path traversal & bad ObjectId are rejected (400)", async () => {
      const r1 = await request("POST", "", {
        token: tokenA,
        body: {
          ipoId: "../secret",
          investorProfileId: String(profileAId),
          category: "retail",
          lotsApplied: 1,
          bidPrice: 110,
        },
      });
      assert.strictEqual(r1.status, 400);

      const r2 = await request("POST", "", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileId: "123456789012",
          category: "retail",
          lotsApplied: 1,
          bidPrice: 110,
        },
      });
      assert.strictEqual(r2.status, 400);
    });

    await test("8. Read applications enforces user isolation and safe masked profile DTO", async () => {
      const resB = await request("GET", "", { token: tokenB });
      assert.strictEqual(resB.status, 200);
      assert.strictEqual(resB.data.applications.length, 0);

      const resA = await request("GET", "", { token: tokenA });
      assert.strictEqual(resA.status, 200);
      assert.strictEqual(resA.data.applications.length, 1);
      const prof = resA.data.applications[0].investorProfile;
      assert.deepStrictEqual(Object.keys(prof).sort(), [
        "_id",
        "displayName",
        "maskedPan",
        "relationship",
      ]);
      assert.strictEqual(prof.maskedPan, "XXXXXX234F");
    });

    await test("9. PATCH bidPrice validates against authoritative IPO price band", async () => {
      const outOfBand = await request("PATCH", `/${createdAppId}`, {
        token: tokenA,
        body: { bidPrice: 50 },
      });
      assert.strictEqual(outOfBand.status, 422);

      upstoxMode = "unavailable";
      const upstreamDown = await request("PATCH", `/${createdAppId}`, {
        token: tokenA,
        body: { bidPrice: 110 },
      });
      upstoxMode = "ok";
      assert.strictEqual(upstreamDown.status, 422);
    });

    await test("10. PATCH lotsApplied and bidPrice together recalculates financial fields", async () => {
      const res = await request("PATCH", `/${createdAppId}`, {
        token: tokenA,
        body: { lotsApplied: 3, bidPrice: 120 },
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.data.application.sharesApplied, 45);
      assert.strictEqual(res.data.application.amountBlocked, 5400);
    });

    await test("11. PATCH allottedShares cannot exceed sharesApplied and sets manual_user", async () => {
      const over = await request("PATCH", `/${createdAppId}`, {
        token: tokenA,
        body: { allottedShares: 60 },
      });
      assert.strictEqual(over.status, 422);

      const valid = await request("PATCH", `/${createdAppId}`, {
        token: tokenA,
        body: { applicationStatus: "ALLOTTED", allottedShares: 45 },
      });
      assert.strictEqual(valid.status, 200);
      assert.strictEqual(valid.data.application.applicationStatus, "allotted");
      assert.strictEqual(valid.data.application.allottedShares, 45);
      assert.strictEqual(valid.data.application.statusSource, "manual_user");

      const spoof = await request("PATCH", `/${createdAppId}`, {
        token: tokenA,
        body: { statusSource: "official_api" },
      });
      assert.strictEqual(spoof.status, 400);
    });

    await test("12. Cross-user PATCH & DELETE are blocked (404)", async () => {
      const patchB = await request("PATCH", `/${createdAppId}`, {
        token: tokenB,
        body: { lotsApplied: 1 },
      });
      assert.strictEqual(patchB.status, 404);

      const delB = await request("DELETE", `/${createdAppId}`, {
        token: tokenB,
      });
      assert.strictEqual(delB.status, 404);
    });

    await test("13. Missing/deleted investor profile does not crash GET response", async () => {
      profileStore.shift(); // remove profileA from in-memory store
      const resA = await request("GET", "", { token: tokenA });
      assert.strictEqual(resA.status, 200);
      assert.strictEqual(resA.data.applications.length, 1);
      assert.strictEqual(resA.data.applications[0].investorProfile, null);
    });

    await test("14. Owner can delete own application (200)", async () => {
      const delA = await request("DELETE", `/${createdAppId}`, {
        token: tokenA,
      });
      assert.strictEqual(delA.status, 200);
      assert.strictEqual(appStore.docs.length, 0);
    });
  } finally {
    server.close();
    User.findById = origUserFindById;
    InvestorProfile.findOne = origProfileFindOne;
    IpoApplication.findOne = origAppFindOne;
    IpoApplication.find = origAppFind;
    IpoApplication.create = origAppCreate;
    IpoApplication.findOneAndDelete = origAppFindOneAndDelete;
    upstoxIpoService.fetchUpstoxIPODetails = origFetchUpstoxIPODetails;
    config.jwtSecret = originalConfig.jwtSecret;
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

runTests().catch((err) => {
  console.error("Test runner crashed:", err);
  process.exit(1);
});

