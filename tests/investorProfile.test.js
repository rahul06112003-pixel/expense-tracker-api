const assert = require("assert");
const crypto = require("crypto");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const config = require("../src/config/env");
const User = require("../src/models/user");
const InvestorProfile = require("../src/models/investorProfileModel");
const investorProfileRouter = require("../src/routes/investorProfileRoutes");
const errorHandler = require("../src/middleware/errorMiddleware");
const {
  encryptPan,
  decryptPan,
  computePanHmac,
  maskPan,
} = require("../src/utils/panCrypto");
const { redactPanInText } = require("../src/utils/panRedactor");

// Fictional test-only PANs (never real PANs)
const FICTIONAL_PAN_1 = "ABCDE1234F";
const FICTIONAL_PAN_2 = "PQRSX5678K";
const FICTIONAL_INVALID_PAN = "BADPAN1234";

function createInMemoryProfileStore() {
  const docs = [];

  function matchQuery(doc, query) {
    return Object.entries(query).every(([key, expected]) => {
      const actual = doc[key];
      if (expected && typeof expected === "object" && "$ne" in expected) {
        return String(actual) !== String(expected.$ne);
      }
      return String(actual) === String(expected);
    });
  }

  function wrapChain(result) {
    const chain = {
      sort() {
        result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        return chain;
      },
      select() {
        return chain;
      },
      lean() {
        return Promise.resolve(result.map((d) => ({ ...d })));
      },
      then(resolve, reject) {
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return chain;
  }

  function wrapSingle(doc) {
    if (!doc) {
      return {
        select: () => ({ lean: () => Promise.resolve(null) }),
        then: (resolve, reject) => Promise.resolve(null).then(resolve, reject),
      };
    }
    doc.save = async () => {
      doc.updatedAt = new Date();
      return doc;
    };
    return {
      select: () => ({ lean: () => Promise.resolve({ ...doc }) }),
      then: (resolve, reject) => Promise.resolve(doc).then(resolve, reject),
    };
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
          d.panHmac === payload.panHmac
      );
      if (duplicate) {
        const err = new Error("Duplicate key");
        err.code = 11000;
        throw err;
      }
      const now = new Date();
      const doc = {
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
  const originalConfig = {
    jwtSecret: config.jwtSecret,
    panEncryptionKey: config.panEncryptionKey,
    panHmacKey: config.panHmacKey,
    panKeyVersion: config.panKeyVersion,
    geminiApiKey: config.geminiApiKey,
  };

  // Ephemeral test-only secrets in memory (never persisted)
  config.jwtSecret = crypto.randomBytes(32).toString("hex");
  config.panEncryptionKey = crypto.randomBytes(32).toString("hex");
  config.panHmacKey = crypto.randomBytes(32).toString("hex");
  config.panKeyVersion = 1;

  // 1. Unit tests for PAN crypto & redaction
  const userId1 = new mongoose.Types.ObjectId();
  const userId2 = new mongoose.Types.ObjectId();
  const profileId = new mongoose.Types.ObjectId();

  const enc1 = encryptPan({ pan: "abcde1234f", userId: userId1, profileId });
  const enc2 = encryptPan({ pan: FICTIONAL_PAN_1, userId: userId1, profileId });

  assert.notStrictEqual(enc1.panCiphertext, enc2.panCiphertext, "Random IV must produce distinct ciphertexts");
  assert.notStrictEqual(enc1.panIv, enc2.panIv);
  assert.strictEqual(enc1.maskedPan, "XXXXXX234F");
  assert.strictEqual(maskPan(FICTIONAL_PAN_1), "XXXXXX234F");
  assert.ok(!enc1.panCiphertext.includes(FICTIONAL_PAN_1), "Ciphertext must not contain plaintext PAN");

  const decrypted = decryptPan({
    panCiphertext: enc1.panCiphertext,
    panIv: enc1.panIv,
    panAuthTag: enc1.panAuthTag,
    userId: userId1,
    profileId,
  });
  assert.strictEqual(decrypted, FICTIONAL_PAN_1);

  // AAD binding: wrong userId must fail decryption
  assert.throws(() => {
    decryptPan({
      panCiphertext: enc1.panCiphertext,
      panIv: enc1.panIv,
      panAuthTag: enc1.panAuthTag,
      userId: userId2,
      profileId,
    });
  }, "Decryption with wrong userId AAD must throw");

  // Tampered authTag must fail decryption
  assert.throws(() => {
    const badTag = Buffer.from(enc1.panAuthTag, "base64");
    badTag[0] ^= 0xff;
    decryptPan({
      panCiphertext: enc1.panCiphertext,
      panIv: enc1.panIv,
      panAuthTag: badTag.toString("base64"),
      userId: userId1,
      profileId,
    });
  }, "Tampered authTag must throw");

  // HMAC scoping: deterministic per user, distinct across users
  const hmacA1 = computePanHmac({ pan: " abcde1234f ", userId: userId1 });
  const hmacA2 = computePanHmac({ pan: FICTIONAL_PAN_1, userId: userId1 });
  const hmacB = computePanHmac({ pan: FICTIONAL_PAN_1, userId: userId2 });
  assert.strictEqual(hmacA1, hmacA2);
  assert.notStrictEqual(hmacA1, hmacB);

  // PAN redaction helper
  assert.strictEqual(
    redactPanInText(`Invalid PAN ${FICTIONAL_PAN_1} detected`),
    "Invalid PAN [REDACTED_PAN] detected"
  );

  // 2. Verify Gemini service scrubs PANs before sending prompt/history
  const genaiPkg = require("@google/genai");
  const OrigGoogleGenAI = genaiPkg.GoogleGenAI;
  let capturedGeminiCall = null;
  genaiPkg.GoogleGenAI = class MockGoogleGenAI {
    constructor() {
      this.models = {
        generateContent: async (req) => {
          capturedGeminiCall = req;
          return { text: "Budget looks healthy." };
        },
      };
    }
  };
  delete require.cache[require.resolve("../src/services/geminiService")];
  const geminiService = require("../src/services/geminiService");
  config.geminiApiKey = "test-gemini-placeholder";
  await geminiService.generateFinanceReply({
    prompt: `Check my expenses for PAN ${FICTIONAL_PAN_1}`,
    history: [{ role: "user", text: `Previous PAN ${FICTIONAL_PAN_2}` }],
    financialContext: { totalExpense: 1000 },
  });
  const serializedGemini = JSON.stringify(capturedGeminiCall);
  assert.ok(!serializedGemini.includes(FICTIONAL_PAN_1), "Fictional PAN 1 must not reach Gemini");
  assert.ok(!serializedGemini.includes(FICTIONAL_PAN_2), "Fictional PAN 2 must not reach Gemini");
  assert.ok(serializedGemini.includes("[REDACTED_PAN]"));
  genaiPkg.GoogleGenAI = OrigGoogleGenAI;

  // 3. API integration tests against Express router + auth + validator + controller
  const store = createInMemoryProfileStore();
  const origUserFindById = User.findById;
  const origProfileMethods = {
    findOne: InvestorProfile.findOne,
    find: InvestorProfile.find,
    create: InvestorProfile.create,
    findOneAndDelete: InvestorProfile.findOneAndDelete,
  };

  User.findById = async (id) => {
    if (String(id) === String(userId1)) {
      return { _id: userId1, name: "User One", emailId: "u1@example.com" };
    }
    if (String(id) === String(userId2)) {
      return { _id: userId2, name: "User Two", emailId: "u2@example.com" };
    }
    return null;
  };
  InvestorProfile.findOne = store.findOne;
  InvestorProfile.find = store.find;
  InvestorProfile.create = store.create;
  InvestorProfile.findOneAndDelete = store.findOneAndDelete;

  const tokenUser1 = jwt.sign({ userId: userId1, email: "u1@example.com" }, config.jwtSecret);
  const tokenUser2 = jwt.sign({ userId: userId2, email: "u2@example.com" }, config.jwtSecret);

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/investor-profiles", investorProfileRouter);
  app.use(errorHandler);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/investor-profiles`;

  try {
    // Unauthenticated rejected
    const unauthRes = await fetch(baseUrl);
    assert.strictEqual(unauthRes.status, 401);

    // Missing consent rejected
    const noConsentRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${tokenUser1}`,
      },
      body: JSON.stringify({
        displayName: "Rahul Self",
        relationship: "self",
        pan: FICTIONAL_PAN_1,
        consentAccepted: false,
      }),
    });
    const noConsentText = await noConsentRes.text();
    assert.strictEqual(noConsentRes.status, 400);
    assert.ok(!noConsentText.includes(FICTIONAL_PAN_1), "Validation error must not leak PAN");

    // Invalid PAN format rejected without echoing rejected input value
    const badPanRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${tokenUser1}`,
      },
      body: JSON.stringify({
        displayName: "Invalid Test",
        relationship: "self",
        pan: FICTIONAL_INVALID_PAN,
        consentAccepted: true,
      }),
    });
    const badPanText = await badPanRes.text();
    assert.strictEqual(badPanRes.status, 400);
    assert.ok(!badPanText.includes(FICTIONAL_INVALID_PAN), "Validation response must omit raw rejected PAN");

    // Create valid profile for User 1
    const createRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${tokenUser1}`,
      },
      body: JSON.stringify({
        displayName: "Asha Family",
        relationship: "parent",
        pan: "abcde1234f",
        consentAccepted: true,
        consentHolderConfirmed: true,
        consentVersion: "1.0",
      }),
    });
    const createText = await createRes.text();
    const createBody = JSON.parse(createText);
    assert.strictEqual(createRes.status, 201);
    assert.strictEqual(createBody.profile.maskedPan, "XXXXXX234F");
    assert.strictEqual(createBody.profile.panLast4, "234F");
    assert.strictEqual(createBody.profile.consent.accepted, true);
    assert.ok(!createText.toUpperCase().includes(FICTIONAL_PAN_1), "Response must never include raw PAN");
    assert.strictEqual(createBody.profile.panCiphertext, undefined);
    assert.strictEqual(createBody.profile.panHmac, undefined);

    // Ensure DB document has no plaintext PAN
    assert.strictEqual(store.docs.length, 1);
    assert.ok(!JSON.stringify(store.docs[0]).toUpperCase().includes(FICTIONAL_PAN_1));

    // Duplicate PAN for same user -> 409
    const dupRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${tokenUser1}`,
      },
      body: JSON.stringify({
        displayName: "Duplicate Entry",
        relationship: "parent",
        pan: FICTIONAL_PAN_1,
        consentAccepted: true,
      }),
    });
    assert.strictEqual(dupRes.status, 409);

    // Same PAN allowed for User 2 (per-user isolation)
    const user2CreateRes = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${tokenUser2}`,
      },
      body: JSON.stringify({
        displayName: "User2 Relative",
        relationship: "sibling",
        pan: FICTIONAL_PAN_1,
        consentAccepted: true,
      }),
    });
    assert.strictEqual(user2CreateRes.status, 201);

    // GET lists only User 1's own profiles with masked PAN
    const listRes = await fetch(baseUrl, {
      headers: { Cookie: `token=${tokenUser1}` },
    });
    const listBody = await listRes.json();
    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listBody.profiles.length, 1);
    assert.strictEqual(listBody.profiles[0].maskedPan, "XXXXXX234F");

    const profile1Id = createBody.profile._id;

    // Cross-user PATCH blocked (404)
    const crossPatchRes = await fetch(`${baseUrl}/${profile1Id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${tokenUser2}`,
      },
      body: JSON.stringify({ displayName: "Hacked Name" }),
    });
    assert.strictEqual(crossPatchRes.status, 404);

    // PATCH PAN without fresh consent blocked (400)
    const patchNoConsentRes = await fetch(`${baseUrl}/${profile1Id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${tokenUser1}`,
      },
      body: JSON.stringify({ pan: FICTIONAL_PAN_2 }),
    });
    assert.strictEqual(patchNoConsentRes.status, 400);

    // PATCH PAN with consent succeeds and re-encrypts
    const patchPanRes = await fetch(`${baseUrl}/${profile1Id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: `token=${tokenUser1}`,
      },
      body: JSON.stringify({
        displayName: "Asha Updated",
        pan: FICTIONAL_PAN_2,
        consentAccepted: true,
      }),
    });
    const patchPanBody = await patchPanRes.json();
    assert.strictEqual(patchPanRes.status, 200);
    assert.strictEqual(patchPanBody.profile.displayName, "Asha Updated");
    assert.strictEqual(patchPanBody.profile.maskedPan, "XXXXXX678K");
    const decryptedUpdated = decryptPan({
      panCiphertext: store.docs[0].panCiphertext,
      panIv: store.docs[0].panIv,
      panAuthTag: store.docs[0].panAuthTag,
      userId: userId1,
      profileId: profile1Id,
    });
    assert.strictEqual(decryptedUpdated, FICTIONAL_PAN_2);

    // Cross-user DELETE blocked (404)
    const crossDelRes = await fetch(`${baseUrl}/${profile1Id}`, {
      method: "DELETE",
      headers: { Cookie: `token=${tokenUser2}` },
    });
    assert.strictEqual(crossDelRes.status, 404);

    // Owner DELETE succeeds and purges record
    const delRes = await fetch(`${baseUrl}/${profile1Id}`, {
      method: "DELETE",
      headers: { Cookie: `token=${tokenUser1}` },
    });
    assert.strictEqual(delRes.status, 200);

    const listAfterDel = await fetch(baseUrl, {
      headers: { Cookie: `token=${tokenUser1}` },
    });
    const listAfterDelBody = await listAfterDel.json();
    assert.strictEqual(listAfterDelBody.profiles.length, 0);

    console.log("ALL INVESTOR PROFILE SECURITY & API TESTS PASSED");
  } finally {
    server.close();
    User.findById = origUserFindById;
    InvestorProfile.findOne = origProfileMethods.findOne;
    InvestorProfile.find = origProfileMethods.find;
    InvestorProfile.create = origProfileMethods.create;
    InvestorProfile.findOneAndDelete = origProfileMethods.findOneAndDelete;
    Object.assign(config, originalConfig);
  }
}

runTests().catch((err) => {
  console.error("TEST SUITE FAILED:", err);
  process.exit(1);
});
