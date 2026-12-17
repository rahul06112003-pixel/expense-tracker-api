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
const allotmentService = require("../src/services/allotmentService");
const registrarService = require("../src/services/registrarService");
const { encryptPan } = require("../src/utils/panCrypto");
const ipoAllotmentRouter = require("../src/routes/ipoAllotmentRoutes");
const errorHandler = require("../src/middleware/errorMiddleware");

// Fictional test-only PANs (never real PANs)
const PAN_RAHUL = "ABCDE1234F";
const PAN_FATHER = "PQRSX5678K";
const PAN_BROTHER = "LMNOP9012Q";
const PAN_OTHER_USER = "WXYZA3456Z";

const FICTIONAL_IPO = {
  id: "acme-fintech-limited-ipo",
  name: "Acme Fintech Limited IPO",
  symbol: "ACMEFIN",
  issue_type: "regular",
  lot_size: 15,
  minimum_price: 100,
  maximum_price: 120,
  status: "closed",
  registrar_info: {
    name: "MUFG Intime India Private Limited",
  },
};

const INTEGRATED_IPO = {
  id: "beta-tech-ipo",
  name: "Beta Tech Limited IPO",
  symbol: "BETATECH",
  issue_type: "regular",
  lot_size: 10,
  minimum_price: 200,
  maximum_price: 220,
  status: "closed",
  registrar_info: {
    name: "Integrated Registry Management Services",
  },
};

async function runTests() {
  const originalConfig = {
    jwtSecret: config.jwtSecret,
    panEncryptionKey: config.panEncryptionKey,
    panHmacKey: config.panHmacKey,
    nseEipoBaseUrl: config.nseEipoBaseUrl,
    nseEipoVersion: config.nseEipoVersion,
    nseEipoAuthToken: config.nseEipoAuthToken,
    nseEipoMemberCode: config.nseEipoMemberCode,
  };

  config.jwtSecret = crypto.randomBytes(32).toString("hex");
  config.panEncryptionKey = crypto.randomBytes(32).toString("hex");
  config.panHmacKey = crypto.randomBytes(32).toString("hex");

  const userAId = new mongoose.Types.ObjectId();
  const userBId = new mongoose.Types.ObjectId();
  const rahulId = new mongoose.Types.ObjectId();
  const fatherId = new mongoose.Types.ObjectId();
  const brotherId = new mongoose.Types.ObjectId();
  const otherUserProfileId = new mongoose.Types.ObjectId();

  function makeProfile(profileId, userId, displayName, relationship, pan) {
    const enc = encryptPan({ pan, userId, profileId });
    return {
      _id: profileId,
      user: userId,
      displayName,
      relationship,
      maskedPan: enc.maskedPan,
      panLast4: enc.panLast4,
      panCiphertext: enc.panCiphertext,
      panIv: enc.panIv,
      panAuthTag: enc.panAuthTag,
    };
  }

  const profiles = [
    makeProfile(rahulId, userAId, "Rahul", "self", PAN_RAHUL),
    makeProfile(fatherId, userAId, "Father", "parent", PAN_FATHER),
    makeProfile(brotherId, userAId, "Brother", "sibling", PAN_BROTHER),
    makeProfile(otherUserProfileId, userBId, "User B", "self", PAN_OTHER_USER),
  ];

  const applications = [
    {
      _id: new mongoose.Types.ObjectId(),
      user: userAId,
      investorProfile: rahulId,
      ipoId: FICTIONAL_IPO.id,
      ipoName: FICTIONAL_IPO.name,
      ipoSymbol: FICTIONAL_IPO.symbol,
      sharesApplied: 30,
      applicationNumber: "APP-001",
      applicationStatus: "applied",
      allottedShares: null,
      statusSource: "manual_user",
      allotmentResult: "pending",
      allotmentCheckedAt: null,
      async save() {
        return this;
      },
    },
  ];

  const origUserFindById = User.findById;
  const origProfileFind = InvestorProfile.find;
  const origProfileFindOne = InvestorProfile.findOne;
  const origAppFindOne = IpoApplication.findOne;
  const origFetchUpstoxIPODetails = upstoxIpoService.fetchUpstoxIPODetails;
  const origFetchNseAllotmentForPan = allotmentService.fetchNseAllotmentForPan;

  User.findById = async (id) => {
    if (String(id) === String(userAId)) return { _id: userAId };
    if (String(id) === String(userBId)) return { _id: userBId };
    return null;
  };

  InvestorProfile.find = (query) => {
    const ids = (query._id?.$in || []).map(String);
    const matched = profiles.filter(
      (p) => ids.includes(String(p._id)) && String(p.user) === String(query.user)
    );
    return {
      select: () => ({
        lean: () => Promise.resolve(matched.map((m) => ({ ...m }))),
      }),
    };
  };

  InvestorProfile.findOne = (query) => {
    const found =
      profiles.find(
        (p) =>
          String(p._id) === String(query._id) &&
          String(p.user) === String(query.user)
      ) || null;
    return {
      lean: () => Promise.resolve(found ? { ...found } : null),
    };
  };

  IpoApplication.findOne = async (query) => {
    return (
      applications.find(
        (a) =>
          String(a.user) === String(query.user) &&
          String(a.investorProfile) === String(query.investorProfile) &&
          a.ipoId === query.ipoId
      ) || null
    );
  };

  upstoxIpoService.fetchUpstoxIPODetails = async (ipoId) => {
    if (ipoId === FICTIONAL_IPO.id) {
      return { item: { ...FICTIONAL_IPO }, cached: false, stale: false, fetchedAt: Date.now() };
    }
    if (ipoId === INTEGRATED_IPO.id) {
      return { item: { ...INTEGRATED_IPO }, cached: false, stale: false, fetchedAt: Date.now() };
    }
    const err = new Error("IPO not found");
    err.statusCode = 404;
    throw err;
  };

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/ipo-allotment", ipoAllotmentRouter);
  app.use(errorHandler);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/ipo-allotment`;
  const tokenA = jwt.sign({ userId: String(userAId) }, config.jwtSecret);

  async function post(path, { token, body } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers["Cookie"] = `token=${token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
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

  try {
    await test("1. Missing NSE API credentials returns verification_unavailable honestly", async () => {
      config.nseEipoBaseUrl = "";
      config.nseEipoAuthToken = "";
      const res = await post("/check", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileIds: [String(rahulId)],
          consentToDisclosePan: true,
        },
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.data.providerConfigured, false);
      assert.strictEqual(res.data.results[0].status, "verification_unavailable");
      assert.strictEqual(res.data.results[0].statusLabel, "Verification Unavailable");
      assert.strictEqual(
        res.data.officialRegistrar.portalUrl,
        "https://in.mpms.mufg.com/Initial_Offer/public-issues.html"
      );
    });

    await test("2. Consent confirmation is required before PAN-based allotment check (400)", async () => {
      const res = await post("/check", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileIds: [String(rahulId)],
          consentToDisclosePan: false,
        },
      });
      assert.strictEqual(res.status, 400);
    });

    await test("3. Multiple investor checks: Allotted, Not Allotted, Pending without exposing PAN", async () => {
      config.nseEipoBaseUrl = "https://mock-nse.local/eipo";
      config.nseEipoAuthToken = "mock-member-token";

      allotmentService.fetchNseAllotmentForPan = async ({ panNumber }) => {
        if (panNumber === PAN_RAHUL) {
          return { status: "allotted", allottedShares: 15, statusSource: "official_api", message: "Allotted" };
        }
        if (panNumber === PAN_FATHER) {
          return { status: "not_allotted", allottedShares: 0, statusSource: "official_api", message: "Not Allotted" };
        }
        return { status: "pending", allottedShares: null, statusSource: "official_api", message: "Pending" };
      };

      const res = await post("/check", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileIds: [String(rahulId), String(fatherId), String(brotherId)],
          consentToDisclosePan: true,
        },
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.data.providerConfigured, true);
      assert.strictEqual(res.data.results.length, 3);
      assert.strictEqual(res.data.results[0].status, "allotted");
      assert.strictEqual(res.data.results[1].status, "not_allotted");
      assert.strictEqual(res.data.results[2].status, "pending");

      const rawJson = JSON.stringify(res.data);
      assert.ok(!rawJson.includes(PAN_RAHUL), "Response must never expose Rahul's raw PAN");
      assert.ok(!rawJson.includes(PAN_FATHER), "Response must never expose Father's raw PAN");
      assert.ok(!rawJson.includes(PAN_BROTHER), "Response must never expose Brother's raw PAN");
      assert.strictEqual(applications[0].statusSource, "official_api");
      assert.strictEqual(applications[0].allotmentResult, "allotted");
    });

    await test("4. NSE API No Record Found and Unavailable are never mapped to Not Allotted", async () => {
      config.nseEipoBaseUrl = "https://mock-nse.local/eipo";
      config.nseEipoAuthToken = "mock-member-token";

      const noRec = await origFetchNseAllotmentForPan({
        symbol: "ACMEFIN",
        panNumber: PAN_RAHUL,
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          json: async () => ({ data: [] }),
        }),
      });
      assert.strictEqual(noRec.status, "no_record_found");

      const unavail = await origFetchNseAllotmentForPan({
        symbol: "ACMEFIN",
        panNumber: PAN_RAHUL,
        fetchImpl: async () => ({
          ok: false,
          status: 503,
        }),
      });
      assert.strictEqual(unavail.status, "verification_unavailable");
    });

    await test("5. Invalid IPO symbol/id returns 404", async () => {
      const res = await post("/check", {
        token: tokenA,
        body: {
          ipoId: "non-existent-ipo",
          investorProfileIds: [String(rahulId)],
          consentToDisclosePan: true,
        },
      });
      assert.strictEqual(res.status, 404);
    });

    await test("6. Cross-user profile access is prevented (404) & unauthenticated blocked (401)", async () => {
      const unauth = await post("/check", { body: {} });
      assert.strictEqual(unauth.status, 401);

      const crossUser = await post("/check", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileIds: [String(otherUserProfileId)],
          consentToDisclosePan: true,
        },
      });
      assert.strictEqual(crossUser.status, 404);
    });

    await test("7. PAN redaction in validation errors and NSE error messages", async () => {
      config.nseEipoBaseUrl = "https://mock-nse.local/eipo";
      config.nseEipoAuthToken = "mock-member-token";
      const errLookup = await origFetchNseAllotmentForPan({
        symbol: "ACMEFIN",
        panNumber: PAN_RAHUL,
        fetchImpl: async () => {
          throw new Error(`Upstream failed for PAN ${PAN_RAHUL}`);
        },
      });
      assert.ok(!errLookup.message.includes(PAN_RAHUL));
      assert.ok(errLookup.message.includes("[REDACTED_PAN]"));
    });

    await test("8. Assisted registrar fallback resolves verified HTTPS portals & confirms assisted_portal", async () => {
      const mufg = registrarService.resolveOfficialRegistrar(FICTIONAL_IPO.registrar_info);
      assert.strictEqual(mufg.identified, true);
      assert.strictEqual(
        mufg.portalUrl,
        "https://in.mpms.mufg.com/Initial_Offer/public-issues.html"
      );

      const integrated = registrarService.resolveOfficialRegistrar(INTEGRATED_IPO.registrar_info);
      assert.strictEqual(integrated.identified, true);
      assert.strictEqual(
        integrated.portalUrl,
        "https://ipostatus.integratedregistry.in/RegistrarsToSTANew.aspx"
      );

      const unsafe = registrarService.isVerifiedRegistrarUrl("http://evil.example.com/pan");
      assert.strictEqual(unsafe, null);

      const confirm = await post("/confirm-assisted", {
        token: tokenA,
        body: {
          ipoId: FICTIONAL_IPO.id,
          investorProfileId: String(rahulId),
          status: "allotted",
          allottedShares: 15,
        },
      });
      assert.strictEqual(confirm.status, 200);
      assert.strictEqual(confirm.data.result.statusSource, "assisted_portal");
      assert.strictEqual(applications[0].statusSource, "assisted_portal");
    });
  } finally {
    server.close();
    User.findById = origUserFindById;
    InvestorProfile.find = origProfileFind;
    InvestorProfile.findOne = origProfileFindOne;
    IpoApplication.findOne = origAppFindOne;
    upstoxIpoService.fetchUpstoxIPODetails = origFetchUpstoxIPODetails;
    allotmentService.fetchNseAllotmentForPan = origFetchNseAllotmentForPan;
    Object.assign(config, originalConfig);
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

runTests().catch((err) => {
  console.error("Test runner crashed:", err);
  process.exit(1);
});
