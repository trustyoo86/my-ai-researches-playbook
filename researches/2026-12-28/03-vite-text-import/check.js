// experimental.importAttributes를 켜고 끈 결과를 개발 서버(SSR)와 빌드에서 비교한다.
//   npm install && npm run check
import { readFileSync } from 'node:fs'
import { build, createServer, version } from 'vite'

const root = import.meta.dirname
const expected = readFileSync(`${root}/src/prompt.txt`, 'utf8')
const base = { root, configFile: false, logLevel: 'error' }

async function dev(importAttributes) {
  const server = await createServer({
    ...base,
    appType: 'custom',
    server: { middlewareMode: true, ws: false },
    experimental: { importAttributes },
  })
  try {
    return (await server.ssrLoadModule('/src/main.js')).default
  } finally {
    await server.close()
  }
}

async function bundle(importAttributes) {
  const outDir = `${root}/out/${importAttributes ? 'on' : 'off'}`
  await build({
    ...base,
    experimental: { importAttributes },
    build: { outDir, lib: { entry: `${root}/src/main.js`, formats: ['es'], fileName: () => 'main.js' } },
  })
  return (await import(`${outDir}/main.js`)).default
}

console.log(`Vite ${version}`)
const results = {}
for (const on of [false, true]) {
  for (const [name, load] of [['개발', dev], ['빌드', bundle]]) {
    const { prompt, configExports } = await load(on)
    results[`${on}-${name}`] = prompt === expected
    console.log(`옵션 ${on ? '켬' : '끔'} / ${name}`)
    console.log(`  prompt: ${JSON.stringify(prompt.slice(0, 48))} ${prompt === expected ? '(원문과 같음)' : '(원문이 아님!)'}`)
    console.log(`  config.json이 내보낸 이름: ${configExports.join(', ')}`)
  }
}
if (!results['true-개발'] || !results['true-빌드']) process.exitCode = 1
