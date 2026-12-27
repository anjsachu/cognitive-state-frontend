export const COLLECTIONS = {
  participants: "participants",
  sessions: "sessions",
  events: "events",
  materials: "materials",
  settings: "settings",
  cameraFeatures: "camera_features",
};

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
  [COLLECTIONS.settings]: [],
  [COLLECTIONS.events]: [
    [{ sessionId: 1, seq: 1 }, { unique: true }],
    [{ participantCode: 1 }],
    [{ sessionId: 1, type: 1, t: 1 }],
  ],
  [COLLECTIONS.cameraFeatures]: [
    [{ sessionId: 1, fromT: 1 }, { unique: true }],
    [{ participantCode: 1 }],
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
      if (err?.code !== NAMESPACE_EXISTS) throw err;
    }
  }

  try {
    await db.command({ collMod: name, validator });
  } catch (err) {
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
