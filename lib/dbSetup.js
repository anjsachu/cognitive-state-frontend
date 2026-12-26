// lib/dbSetup.js
// Prepares the database automatically the first time the app connects:
// creates the collections, their rules and their indexes.
// Safe to run again: anything that already exists is left as it is.

export const COLLECTIONS = {
  participants: "participants",
  sessions: "sessions",
  events: "events",
  materials: "materials",
  settings: "settings",
  cameraFeatures: "camera_features", // the camera-feature dataset, one document per 20 s (lib/cameraFeatures.js)
};

// MongoDB itself refuses documents missing these fields (a safety net behind lib/validate.js)
const VALIDATORS = {
  [COLLECTIONS.participants]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["participantCode", "createdAt"],
      properties: {
        participantCode: { bsonType: "string", pattern: "^P[0-9]{3,4}$" },
        createdAt: { bsonType: "date" },
      },
    },
  },
  [COLLECTIONS.sessions]: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "sessionId",
        "participantCode",
        "consent",
        "status",
        "serverStartedAt",
      ],
      properties: {
        sessionId: { bsonType: "string" },
        participantCode: { bsonType: "string" },
        consent: { bsonType: "object" },
        status: { enum: ["active", "ended"] },
        serverStartedAt: { bsonType: "date" },
      },
    },
  },
  [COLLECTIONS.materials]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["materialId", "title", "fileId", "pageCount", "pages"],
      properties: {
        materialId: {
          bsonType: "string",
          pattern: "^[a-z0-9][a-z0-9-]{1,60}$",
        },
        title: { bsonType: "string" },
        fileId: { bsonType: "objectId" },
        pageCount: { bsonType: "number", minimum: 1 },
        pages: { bsonType: "array" },
      },
    },
  },
  [COLLECTIONS.settings]: {
    $jsonSchema: {
      bsonType: "object",
      properties: {
        showAiBox: { bsonType: "bool" },
        showTestTools: { bsonType: "bool" },
        checkInMinutes: { bsonType: "number", minimum: 0, maximum: 30 },
        showStuckButton: { bsonType: "bool" },
        checkNotes: { bsonType: "bool" },
        lessons: { bsonType: "bool" },
        lessonHoldBack: { bsonType: "number", minimum: 0, maximum: 100 },
        lessonMinutes: { bsonType: "number", minimum: 1, maximum: 30 },
      },
    },
  },
  [COLLECTIONS.cameraFeatures]: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "sessionId",
        "participantCode",
        "fromT",
        "toT",
        "frames",
        "format",
        "data",
        "receivedAt",
      ],
      properties: {
        sessionId: { bsonType: "string" },
        participantCode: { bsonType: "string" },
        fromT: { bsonType: "number", minimum: 0 },
        toT: { bsonType: "number", minimum: 0 },
        frames: { bsonType: "number", minimum: 1 },
        format: { bsonType: "string" },
        data: { bsonType: "binData" },
        receivedAt: { bsonType: "date" },
      },
    },
  },
  [COLLECTIONS.events]: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "sessionId",
        "participantCode",
        "seq",
        "t",
        "type",
        "receivedAt",
      ],
      properties: {
        sessionId: { bsonType: "string" },
        participantCode: { bsonType: "string" },
        seq: { bsonType: "number", minimum: 0 },
        t: { bsonType: "number", minimum: 0 },
        type: { bsonType: "string" },
        receivedAt: { bsonType: "date" },
      },
    },
  },
};

const INDEXES = {
  [COLLECTIONS.participants]: [[{ participantCode: 1 }, { unique: true }]],
  [COLLECTIONS.sessions]: [
    [{ sessionId: 1 }, { unique: true }],
    [{ participantCode: 1 }],
    [{ serverStartedAt: -1 }],
  ],
  [COLLECTIONS.materials]: [[{ materialId: 1 }, { unique: true }]],
  [COLLECTIONS.settings]: [], // a single document
  [COLLECTIONS.events]: [
    [{ sessionId: 1, seq: 1 }, { unique: true }], // stops duplicate events from retries
    [{ participantCode: 1 }], // fast deletion when someone withdraws
    [{ sessionId: 1, type: 1, t: 1 }], // fast export by session and event type
  ],
  [COLLECTIONS.cameraFeatures]: [
    [{ sessionId: 1, fromT: 1 }, { unique: true }], // a chunk sent twice (a retry) is stored once
    [{ participantCode: 1 }], // fast deletion when someone withdraws
  ],
};

const NAMESPACE_EXISTS = 48;

async function ensureCollection(db, name, validator) {
  const exists = await db
    .listCollections({ name }, { nameOnly: true })
    .hasNext();

  if (!exists) {
    try {
      await db.createCollection(name, { validator });
      return;
    } catch (err) {
      // Another server process created it at the same moment: fine, update its rules below
      if (err?.code !== NAMESPACE_EXISTS) throw err;
    }
  }

  try {
    await db.command({ collMod: name, validator });
  } catch (err) {
    // Some database users may not change rules on existing collections. Not fatal.
    console.warn(
      `[db] could not update rules for "${name}" (${err?.codeName ?? err?.message})`,
    );
  }
}

export async function ensureDatabase(db) {
  for (const [name, validator] of Object.entries(VALIDATORS)) {
    await ensureCollection(db, name, validator);
    for (const [keys, options = {}] of INDEXES[name]) {
      await db.collection(name).createIndex(keys, options);
    }
  }
  console.log(
    `[db] collections, rules and indexes ready in "${db.databaseName}"`,
  );
}
