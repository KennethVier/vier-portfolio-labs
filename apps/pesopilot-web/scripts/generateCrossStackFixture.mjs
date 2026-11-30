import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildCrossStackContractFixtures } from '../src/features/ai-insights/gateway/crossStackContractFixture.js'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const outputPath = path.resolve(
  currentDir,
  '../../../services/pesopilot-service/src/test/resources/fixtures/frontend-normalized-context.json',
)

const fixtures = buildCrossStackContractFixtures()
fs.mkdirSync(path.dirname(outputPath), { recursive: true })
fs.writeFileSync(outputPath, `${JSON.stringify(fixtures, null, 2)}\n`, 'utf8')
console.log(`Generated cross-stack contract fixture at ${outputPath}`)
