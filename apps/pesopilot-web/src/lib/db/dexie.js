import Dexie from 'dexie'

import {
  PESOPILOT_DB_NAME,
  PESOPILOT_DB_VERSION,
  pesopilotSchemaV1,
  pesopilotSchemaV2,
  pesopilotSchemaV3,
} from './schema.js'

export const db = new Dexie(PESOPILOT_DB_NAME)

db.version(1).stores(pesopilotSchemaV1)
db.version(2).stores(pesopilotSchemaV2)
db.version(PESOPILOT_DB_VERSION).stores(pesopilotSchemaV3)
